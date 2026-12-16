import { useEffect, useState } from "react";
import { MessageSquare } from "lucide-react";
import { supabase } from "../../lib/supabase.js";
import { useSearchParams } from "../../lib/router.jsx";
import { useAuth } from "../../lib/auth.jsx";
import {
  Btn, EmptyState, FormField, Modal, Notice, PageHeader, Pagination, Pills, SearchInput, Spinner, StatusBadge, TableWrap,
  ago, fmtDate, fmtDateTime, inputCls, likeSafe, statusLabel, td, th, todayISO, useDebounced, usePaged, useRows, useToast,
} from "./ui.jsx";

const STATUSES = ["new", "in_progress", "replied", "converted", "closed"];
const FILTERS = ["all", "new", "unassigned", "mine", "followup", "in_progress", "replied", "converted", "closed"];
const FILTER_LABEL = { followup: "follow-up due", mine: "assigned to me", in_progress: "in progress" };
const COLUMNS = "id, kind, name, email, phone, experience_title, interest_category, preferred_date, guests, message, status, assigned_to, follow_up_on, created_at";

export function EnquiriesPanel() {
  const auth = useAuth();
  const me = auth.session.user.id;
  const [params] = useSearchParams();
  const [filter, setFilter] = useState(FILTERS.includes(params.get("f")) ? params.get("f") : "new");
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [open, setOpen] = useState(null);
  const debounced = useDebounced(search);
  useEffect(() => { if (FILTERS.includes(params.get("f"))) setFilter(params.get("f")); if (params.get("q") !== null) setSearch(params.get("q") ?? ""); }, [params]);
  const team = useRows(() => supabase.from("staff_profiles").select("user_id, display_name, role, is_active, can_manage_enquiries").eq("is_active", true));
  const nameOf = (id) => (id === me ? "You" : team.rows?.find((t) => t.user_id === id)?.display_name ?? (id ? "A teammate" : "Unassigned"));

  const { rows, total, error, loading, page, pageSize, setPage, reload } = usePaged((from, to) => {
    let q = supabase.from("enquiries").select(COLUMNS, { count: "exact" });
    if (STATUSES.includes(filter)) q = q.eq("status", filter);
    if (filter === "unassigned") q = q.is("assigned_to", null).in("status", ["new", "in_progress"]);
    if (filter === "mine") q = q.eq("assigned_to", me).in("status", ["new", "in_progress", "replied"]);
    if (filter === "followup") q = q.lte("follow_up_on", todayISO()).in("status", ["new", "in_progress", "replied"]);
    const s = likeSafe(debounced);
    if (s) q = q.or(`name.ilike.%${s}%,email.ilike.%${s}%,experience_title.ilike.%${s}%,message.ilike.%${s}%`);
    return q.order("created_at", { ascending: false }).range(from, to);
  }, [filter, debounced, me]);

  return (
    <section className="space-y-4">
      <PageHeader title="Enquiries" subtitle="Questions from the site. Claim one, record notes, set a follow-up and move it through to converted or closed.">
        <Btn tone="quiet" onClick={reload}>Refresh</Btn>
      </PageHeader>
      <SearchInput className="max-w-md" value={search} onChange={setSearch} placeholder="Name, email, experience, message" label="Search enquiries" />
      <Pills label="Filter enquiries" value={filter} onChange={setFilter} options={FILTERS.map((f) => ({ value: f, label: FILTER_LABEL[f] ?? statusLabel(f) }))} />
      {error && <Notice tone="error">{error}</Notice>}
      {loading && !rows && <Spinner />}
      {rows && rows.length === 0 && <EmptyState icon={MessageSquare} title="No enquiries here">Try another filter or clear the search.</EmptyState>}
      {rows && rows.length > 0 && (
        <TableWrap label="Enquiries">
          <thead><tr><th className={th}>From</th><th className={th}>About</th><th className={th}>Received</th><th className={th}>Owner</th><th className={th}>Status</th><th className={th}><span className="sr-only">Actions</span></th></tr></thead>
          <tbody className="divide-y divide-forest-800/10">
            {rows.map((e) => (
              <tr key={e.id} className="hover:bg-forest-800/[0.03]">
                <td className={td + " min-w-[9rem]"}>{e.name}<span className="block text-xs text-forest-700">{e.email}</span></td>
                <td className={td + " min-w-[10rem]"}>{e.experience_title ?? (e.interest_category ? `General · ${e.interest_category.replace(/-/g, " ")}` : "General enquiry")}</td>
                <td className={td + " whitespace-nowrap"}>{ago(e.created_at)}{e.follow_up_on && <span className="block text-xs text-clay-700">Follow up {fmtDate(e.follow_up_on)}</span>}</td>
                <td className={td}>{nameOf(e.assigned_to)}</td>
                <td className={td}><StatusBadge status={e.status} /></td>
                <td className={td}><Btn tone="quiet" size="sm" onClick={() => setOpen(e)} aria-label={`Open enquiry from ${e.name}`}>Open</Btn></td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      <Pagination page={page} pageSize={pageSize} total={total} onPage={setPage} />
      {open && <EnquiryModal enquiry={open} me={me} isOwner={auth.isOwner} team={team.rows ?? []} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); reload(); }} />}
    </section>
  );
}

function EnquiryModal({ enquiry: e, me, isOwner, team, onClose, onChanged }) {
  const toast = useToast();
  const [status, setStatus] = useState(e.status);
  const [assignee, setAssignee] = useState(e.assigned_to ?? "");
  const [follow, setFollow] = useState(e.follow_up_on ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [note, setNote] = useState("");
  const notes = useRows(() => supabase.from("enquiry_notes").select("id, author_name, body, created_at").eq("enquiry_id", e.id).order("created_at"), [e.id]);

  async function save(patch, okText = "Saved.") {
    setBusy(true); setErr(null);
    const { data, error } = await supabase.from("enquiries").update(patch).eq("id", e.id).select("id");
    setBusy(false);
    if (error || !data?.length) {
      setErr(error?.message?.includes("claim") || error?.message?.includes("cannot be assigned") ? error.message.replace(/^.*?:\s*/, "") : "That change wasn't saved. You may not have permission.");
      return false;
    }
    toast.success(okText);
    return true;
  }
  async function saveAll() {
    const patch = {};
    if (status !== e.status) patch.status = status;
    if ((assignee || null) !== (e.assigned_to ?? null)) patch.assigned_to = assignee || null;
    if ((follow || null) !== (e.follow_up_on ?? null)) patch.follow_up_on = follow || null;
    if (!Object.keys(patch).length) return;
    if (await save(patch)) onChanged();
  }
  async function claim() { if (await save({ assigned_to: me }, "Assigned to you.")) onChanged(); }
  async function release() { if (await save({ assigned_to: null }, "Released.")) onChanged(); }
  async function addNote() {
    const body = note.trim();
    if (!body) { setErr("Write a note first."); return; }
    setBusy(true); setErr(null);
    const { error } = await supabase.from("enquiry_notes").insert({ enquiry_id: e.id, body });
    setBusy(false);
    if (error) { setErr("The note wasn't saved."); return; }
    setNote(""); notes.reload(); toast.success("Note added.");
  }
  const assignable = team.filter((t) => t.role === "owner" || t.can_manage_enquiries);
  const mine = e.assigned_to === me;

  return (
    <Modal open onClose={onClose} title={`Enquiry from ${e.name}`} size="lg"
      footer={<><Btn tone="quiet" onClick={onClose}>Close</Btn><Btn tone="gold" loading={busy} onClick={saveAll}>Save changes</Btn></>}>
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-3"><StatusBadge status={e.status} /><span className="text-xs text-forest-700">{fmtDateTime(e.created_at)}</span></div>
          <p className="text-sm font-semibold text-forest-800">{e.experience_title ?? "General enquiry"}</p>
          <p className="whitespace-pre-wrap rounded-xl bg-sand-100 p-4 text-sm text-forest-900">{e.message}</p>
          <p className="text-sm text-forest-700"><a className="underline" href={`mailto:${e.email}`}>{e.email}</a>{e.phone ? ` · ${e.phone}` : ""}{e.preferred_date ? ` · ${fmtDate(e.preferred_date)}` : ""}{e.guests ? ` · ${e.guests} travellers` : ""}</p>
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wider text-forest-700">Notes</p>
            {notes.rows === null ? <Spinner /> : notes.rows.length === 0 ? <p className="text-sm text-forest-700">No notes yet.</p> : (
              <ul className="space-y-2">{notes.rows.map((n) => <li key={n.id} className="rounded-xl border border-forest-800/10 p-3 text-sm"><p className="whitespace-pre-wrap text-forest-900">{n.body}</p><p className="mt-1 text-xs text-forest-700">{n.author_name ?? "Team"} · {fmtDateTime(n.created_at)}</p></li>)}</ul>
            )}
            <div className="mt-3">
              <label htmlFor="enq-note" className="sr-only">New note</label>
              <textarea id="enq-note" rows={2} maxLength={2000} value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="Record what was said or agreed…" className={inputCls()} />
              <Btn tone="quiet" size="sm" className="mt-2" loading={busy} onClick={addNote}>Add note</Btn>
            </div>
          </div>
        </div>
        <div className="min-w-0 space-y-4">
          <FormField id="enq-status" label="Status">
            <select id="enq-status" value={status} onChange={(ev) => setStatus(ev.target.value)} className={inputCls()}>{STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</select>
          </FormField>
          <FormField id="enq-assign" label="Assigned to" hint={isOwner ? "Owners can assign to anyone on the enquiry team." : "You can claim an unassigned enquiry or release your own. Ask an owner to reassign it to someone else."}>
            {isOwner ? (
              <select id="enq-assign" value={assignee} onChange={(ev) => setAssignee(ev.target.value)} className={inputCls()}>
                <option value="">Unassigned</option>
                {assignable.map((t) => <option key={t.user_id} value={t.user_id}>{t.display_name || "Team member"}{t.user_id === me ? " (you)" : ""}</option>)}
              </select>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-forest-900">{mine ? "You" : e.assigned_to ? "A teammate" : "Unassigned"}</span>
                {!e.assigned_to && <Btn size="sm" tone="forest" onClick={claim} loading={busy}>Claim</Btn>}
                {mine && <Btn size="sm" tone="quiet" onClick={release} loading={busy}>Release</Btn>}
              </div>
            )}
          </FormField>
          <FormField id="enq-fu" label="Follow-up reminder"><input id="enq-fu" type="date" value={follow} onChange={(ev) => setFollow(ev.target.value)} className={inputCls()} /></FormField>
          {err && <Notice tone="error">{err}</Notice>}
        </div>
      </div>
    </Modal>
  );
}
