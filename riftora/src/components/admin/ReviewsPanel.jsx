import { useEffect, useState } from "react";
import { Star } from "lucide-react";
import { supabase } from "../../lib/supabase.js";
import { useSearchParams } from "../../lib/router.jsx";
import { builtInTitle } from "../../lib/adminData.js";
import {
  Btn, ConfirmDialog, EmptyState, Modal, Notice, PageHeader, Pagination, Pills, SearchInput, Spinner, StatusBadge, TableWrap,
  fmtDateTime, likeSafe, td, th, useDebounced, usePaged, useToast,
} from "./ui.jsx";

const COLUMNS = "id, author_name, author_origin, experience_id, rating, title, body, photo_url, status, created_at";
const FILTERS = ["pending", "approved", "rejected", "all"];
const Stars = ({ n }) => (
  <span className="inline-flex items-center gap-0.5" role="img" aria-label={`${n} out of 5 stars`}>
    {Array.from({ length: 5 }, (_, i) => <Star key={i} size={14} aria-hidden="true" className={i < n ? "fill-gold-500 text-gold-500" : "text-forest-800/25"} />)}
  </span>
);

export function ReviewsPanel() {
  const [params] = useSearchParams();
  const [filter, setFilter] = useState(FILTERS.includes(params.get("f")) ? params.get("f") : "pending");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(null);
  const debounced = useDebounced(search);
  useEffect(() => { if (FILTERS.includes(params.get("f"))) setFilter(params.get("f")); }, [params]);
  const { rows, total, error, loading, page, pageSize, setPage, reload } = usePaged((from, to) => {
    let q = supabase.from("testimonials").select(COLUMNS, { count: "exact" });
    if (filter !== "all") q = q.eq("status", filter);
    const s = likeSafe(debounced);
    if (s) q = q.or(`author_name.ilike.%${s}%,title.ilike.%${s}%,body.ilike.%${s}%`);
    return q.order("created_at", { ascending: false }).range(from, to);
  }, [filter, debounced], 15);

  return (
    <section className="space-y-4">
      <PageHeader title="Reviews & testimonials" subtitle="Only owners can moderate. A review is public only while its status is approved.">
        <Btn tone="quiet" onClick={reload}>Refresh</Btn>
      </PageHeader>
      <SearchInput className="max-w-md" value={search} onChange={setSearch} placeholder="Author, title or text" label="Search reviews" />
      <Pills label="Filter by status" value={filter} onChange={setFilter} options={FILTERS.map((f) => ({ value: f, label: f }))} />
      {error && <Notice tone="error">{error}</Notice>}
      {loading && !rows && <Spinner />}
      {rows?.length === 0 && <EmptyState icon={Star} title={`No ${filter === "all" ? "" : filter} reviews`}>Reviews arrive from the public form and wait here for moderation. None are ever invented.</EmptyState>}
      {rows?.length > 0 && (
        <TableWrap label="Reviews">
          <thead><tr><th className={th}>Review</th><th className={th}>Experience</th><th className={th}>Received</th><th className={th}>Status</th><th className={th}><span className="sr-only">Actions</span></th></tr></thead>
          <tbody className="divide-y divide-forest-800/10">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td + " min-w-[14rem]"}><Stars n={r.rating} /><p className="font-semibold">{r.title}</p><p className="text-xs text-forest-700">{r.author_name}{r.author_origin ? `, ${r.author_origin}` : ""}</p></td>
                <td className={td}>{builtInTitle(r.experience_id)}</td>
                <td className={td + " whitespace-nowrap"}>{fmtDateTime(r.created_at)}</td>
                <td className={td}><StatusBadge status={r.status} /></td>
                <td className={td}><Btn tone="quiet" size="sm" onClick={() => setOpen(r)} aria-label={`Open review "${r.title}"`}>Open</Btn></td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      <Pagination page={page} pageSize={pageSize} total={total} onPage={setPage} />
      {open && <ReviewModal review={open} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); reload(); }} />}
    </section>
  );
}

function ReviewModal({ review: r, onClose, onChanged }) {
  const toast = useToast();
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  async function setStatus(status) {
    setBusy(true); setErr(null);
    const { data, error } = await supabase.from("testimonials").update({ status }).eq("id", r.id).select("id");
    setBusy(false);
    if (error || !data?.length) { setPending(null); setErr("That change wasn't saved. Only owners can moderate reviews."); return; }
    toast.success(status === "approved" ? "Review published." : status === "rejected" ? "Review rejected." : "Moved back to pending.");
    onChanged();
  }
  const acts = [
    r.status !== "approved" && { to: "approved", label: "Approve and publish", tone: "gold" },
    r.status !== "rejected" && { to: "rejected", label: "Reject", tone: "clay" },
    r.status !== "pending" && { to: "pending", label: "Move to pending", tone: "quiet" },
  ].filter(Boolean);
  return (
    <>
      <Modal open={!pending} onClose={onClose} title={r.title} size="md" footer={acts.map((a) => <Btn key={a.to} tone={a.tone} onClick={() => { setErr(null); setPending(a); }}>{a.label}</Btn>)}>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3"><Stars n={r.rating} /><StatusBadge status={r.status} /></div>
          <p className="text-sm text-forest-700">{r.author_name}{r.author_origin ? `, ${r.author_origin}` : ""} · {builtInTitle(r.experience_id)} · {fmtDateTime(r.created_at)}</p>
          <p className="whitespace-pre-wrap rounded-xl bg-sand-100 p-4 text-sm text-forest-900">{r.body}</p>
          {r.photo_url && <p className="break-all text-sm text-forest-700">Photo link (check it before approving): <a className="underline" href={r.photo_url} target="_blank" rel="noopener noreferrer">{r.photo_url}</a></p>}
          {err && <Notice tone="error">{err}</Notice>}
        </div>
      </Modal>
      <ConfirmDialog open={!!pending} title={pending?.label ?? ""} tone={pending?.tone === "quiet" ? "forest" : pending?.tone} busy={busy} confirmLabel={pending?.label} onCancel={() => setPending(null)} onConfirm={() => setStatus(pending.to)}>
        {pending?.to === "approved" ? <p>This review becomes visible to everyone on the public site.</p> : pending?.to === "rejected" ? <p>The review stays in your records but is never shown publicly.</p> : <p>The review is hidden until you decide.</p>}
      </ConfirmDialog>
    </>
  );
}
