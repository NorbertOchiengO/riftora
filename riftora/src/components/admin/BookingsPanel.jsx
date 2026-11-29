import { useEffect, useState } from "react";
import { CalendarCheck, Mail } from "lucide-react";
import { supabase } from "../../lib/supabase.js";
import { useSearchParams } from "../../lib/router.jsx";
import { callStaffFunction } from "../../lib/opsApi.js";
import {
  Btn, ConfirmDialog, EmptyState, FormField, Modal, Notice, PageHeader, Pagination, Pills, SearchInput, Spinner,
  StatusBadge, TableWrap, fmtDate, fmtDateTime, inputCls, likeSafe, td, th, todayISO, useDebounced, usePaged, useToast,
} from "./ui.jsx";

// Mirrors the database rule (trigger bookings_guard). The database is the
// authority: if this list ever drifts, the database simply refuses the change.
const NEXT = {
  pending: [
    { to: "confirmed", label: "Confirm booking", tone: "forest" },
    { to: "rejected", label: "Reject", tone: "clay" },
    { to: "cancelled", label: "Cancel", tone: "quiet" },
  ],
  confirmed: [
    { to: "completed", label: "Mark completed", tone: "forest" },
    { to: "cancelled", label: "Cancel", tone: "clay" },
  ],
};
const FILTERS = ["all", "pending", "confirmed", "upcoming", "followup", "completed", "rejected", "cancelled"];
const FILTER_LABEL = { followup: "follow-up due", upcoming: "upcoming departures" };
const COLUMNS =
  "id, reference, status, experience_id, experience_title, customer_name, customer_email, customer_phone, preferred_date, guests, message, staff_note, follow_up_on, price_from_snapshot, price_currency_snapshot, created_at, status_changed_at, confirmed_at, payment_status, departure_id, special_requirements, departure:trip_departures(name, departure_date, meeting_point, status)";
const SORTS = {
  newest: ["created_at", false], oldest: ["created_at", true], date: ["preferred_date", true], status: ["status", true],
};

export function BookingsPanel() {
  const [params] = useSearchParams();
  const [filter, setFilter] = useState(params.get("f") && FILTERS.includes(params.get("f")) ? params.get("f") : "pending");
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [sort, setSort] = useState("newest");
  const [open, setOpen] = useState(null);
  const debounced = useDebounced(search);
  useEffect(() => { if (params.get("f") && FILTERS.includes(params.get("f"))) setFilter(params.get("f")); if (params.get("q") !== null) setSearch(params.get("q") ?? ""); }, [params]);

  const { rows, total, error, loading, page, pageSize, setPage, reload } = usePaged((from, to) => {
    let q = supabase.from("bookings").select(COLUMNS, { count: "exact" });
    if (["pending", "confirmed", "completed", "rejected", "cancelled"].includes(filter)) q = q.eq("status", filter);
    if (filter === "upcoming") q = q.eq("status", "confirmed").gte("preferred_date", todayISO());
    if (filter === "followup") q = q.lte("follow_up_on", todayISO()).in("status", ["pending", "confirmed"]);
    const s = likeSafe(debounced);
    if (s) q = q.or(`reference.ilike.%${s}%,customer_name.ilike.%${s}%,customer_email.ilike.%${s}%,experience_title.ilike.%${s}%`);
    const [col, asc] = SORTS[sort];
    return q.order(col, { ascending: asc }).range(from, to);
  }, [filter, debounced, sort]);

  return (
    <section aria-labelledby="bk-h" className="space-y-4">
      <PageHeader title="Bookings" subtitle="Booking requests from the site. Confirming records the decision, then emails the customer (when email is set up).">
        <Btn tone="quiet" onClick={reload}>Refresh</Btn>
      </PageHeader>
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput className="min-w-[14rem] flex-1 sm:max-w-sm" value={search} onChange={setSearch} placeholder="Reference, name, email, experience" label="Search bookings" />
        <label className="flex items-center gap-2 text-sm font-semibold text-forest-800">Sort
          <select value={sort} onChange={(e) => setSort(e.target.value)} className={inputCls() + " !w-auto"}>
            <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
            <option value="date">Requested date</option><option value="status">Status</option>
          </select>
        </label>
      </div>
      <Pills label="Filter by status" value={filter} onChange={setFilter} options={FILTERS.map((f) => ({ value: f, label: FILTER_LABEL[f] ?? f }))} />
      {error && <Notice tone="error">{error}</Notice>}
      {loading && !rows && <Spinner />}
      {rows && rows.length === 0 && <EmptyState icon={CalendarCheck} title="No booking requests here">Try another filter or clear the search.</EmptyState>}
      {rows && rows.length > 0 && (
        <TableWrap label="Bookings">
          <thead><tr><th className={th}>Reference</th><th className={th}>Experience</th><th className={th}>Customer</th><th className={th}>Date</th><th className={th}>Guests</th><th className={th}>Status</th><th className={th}><span className="sr-only">Actions</span></th></tr></thead>
          <tbody className="divide-y divide-forest-800/10">
            {rows.map((b) => (
              <tr key={b.id} className="hover:bg-forest-800/[0.03]">
                <td className={td}><span className="font-mono text-xs font-bold">{b.reference}</span></td>
                <td className={td + " min-w-[10rem]"}>{b.experience_title}</td>
                <td className={td + " min-w-[9rem]"}>{b.customer_name}<span className="block text-xs text-forest-700">{b.customer_email}</span></td>
                <td className={td + " whitespace-nowrap"}>{fmtDate(b.preferred_date)}{b.follow_up_on && <span className="block text-xs text-clay-700">Follow up {fmtDate(b.follow_up_on)}</span>}</td>
                <td className={td}>{b.guests}</td>
                <td className={td}><StatusBadge status={b.status} /></td>
                <td className={td}><Btn tone="quiet" size="sm" onClick={() => setOpen(b)} aria-label={`Open booking ${b.reference}`}>Open</Btn></td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      <Pagination page={page} pageSize={pageSize} total={total} onPage={setPage} />
      {open && <BookingModal booking={open} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); reload(); }} />}
    </section>
  );
}

function BookingModal({ booking: b, onClose, onChanged }) {
  const toast = useToast();
  const [note, setNote] = useState(b.staff_note ?? "");
  const [follow, setFollow] = useState(b.follow_up_on ?? "");
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [mailing, setMailing] = useState(false);
  const [err, setErr] = useState(null);
  const actions = NEXT[b.status] ?? [];

  async function changeStatus(to) {
    setBusy(true); setErr(null);
    const { data, error } = await supabase.from("bookings").update({ status: to }).eq("id", b.id).select("id, status");
    setBusy(false);
    if (error || !data?.length) {
      const m = error?.message ?? "";
      setPending(null);
      setErr(/places left|cannot take confirmations|closed for this|no longer exists|capacity|fully booked|not open/i.test(m)
        ? m.split("\n")[0]
        : m.includes("Invalid booking status") ? "That status change isn't allowed." : "That change wasn't saved. You may not have permission, or the request was already updated. Refresh and try again.");
      return;
    }
    toast.success(`${b.reference} is now ${to}.`);
    if (["confirmed", "rejected", "cancelled"].includes(to)) await emailCustomer();
    onChanged();
  }

  // The server reads the saved status itself and only sends the email that matches it.
  async function emailCustomer() {
    setMailing(true);
    try {
      const r = await callStaffFunction("booking-notify", { bookingId: b.id });
      if (r.reason === "email_not_configured") toast.info("Email isn't set up on the server, so the customer wasn't emailed.");
      else if (r.duplicate) toast.info("The customer was already emailed about this status.");
      else if (r.sent) toast.success("Customer emailed.");
    } catch (e) { toast.error(`The status was saved but the email failed: ${e.message}`); }
    setMailing(false);
  }

  async function saveDetails() {
    setBusy(true); setErr(null);
    const { data, error } = await supabase.from("bookings").update({ staff_note: note.trim() || null, follow_up_on: follow || null }).eq("id", b.id).select("id");
    setBusy(false);
    if (error || !data?.length) { setErr("The note and follow-up date weren't saved."); return; }
    toast.success("Saved.");
  }

  return (
    <>
      <Modal open onClose={onClose} title={`${b.reference} · ${b.experience_title}`} size="md"
        footer={[...(['confirmed', 'rejected', 'cancelled'].includes(b.status) ? [<Btn key="mail" tone="quiet" loading={mailing} onClick={() => emailCustomer()}><Mail size={15} aria-hidden="true" /> Email customer</Btn>] : []), ...actions.map((a) => <Btn key={a.to} tone={a.tone} onClick={() => { setErr(null); setPending(a); }}>{a.label}</Btn>)]}>
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3"><StatusBadge status={b.status} /><span className="text-xs text-forest-700">Received {fmtDateTime(b.created_at)}</span></div>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            <Item k="Customer" v={b.customer_name} />
            <Item k="Email" v={<a className="underline" href={`mailto:${b.customer_email}`}>{b.customer_email}</a>} />
            <Item k="Phone" v={b.customer_phone} />
            <Item k="Requested date" v={fmtDate(b.preferred_date)} />
            <Item k="Travellers" v={b.guests} />
            {b.departure && <Item k="Scheduled departure" v={<>{b.departure.name || "Departure"} · {fmtDate(b.departure.departure_date)} <StatusBadge status={b.departure.status} /></>} />}
            {b.departure?.meeting_point && <Item k="Meeting point" v={b.departure.meeting_point} />}
            {b.special_requirements && <Item k="Special requirements" v={b.special_requirements} />}
            <Item k="Price shown at request" v={b.price_from_snapshot != null ? `From ${b.price_currency_snapshot ?? ""} ${Number(b.price_from_snapshot).toLocaleString("en-US")}` : "None published"} />
            <Item k="Payment" v={String(b.payment_status ?? "").replace(/_/g, " ") || "—"} />
            {b.confirmed_at && <Item k="Confirmed" v={fmtDateTime(b.confirmed_at)} />}
          </dl>
          {b.message && <div><p className="text-xs font-bold uppercase tracking-wider text-forest-700">Customer message</p><p className="mt-1 whitespace-pre-wrap text-sm text-forest-900">{b.message}</p></div>}
          <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
            <FormField id="bk-note" label="Internal note" hint="Never shown to the customer.">
              <textarea id="bk-note" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className={inputCls()} />
            </FormField>
            {["pending", "confirmed"].includes(b.status) && (
              <FormField id="bk-fu" label="Follow up on">
                <input id="bk-fu" type="date" value={follow} onChange={(e) => setFollow(e.target.value)} className={inputCls()} />
              </FormField>
            )}
          </div>
          <Btn tone="quiet" loading={busy && !pending} disabled={note === (b.staff_note ?? "") && follow === (b.follow_up_on ?? "")} onClick={saveDetails}>Save note and follow-up</Btn>
          {actions.length === 0 && <p className="text-sm text-forest-700">This request is {b.status}; no further status changes are possible.</p>}
          {err && <Notice tone="error">{err}</Notice>}
        </div>
      </Modal>
      <ConfirmDialog open={!!pending} title={pending ? `Change to ${pending.to}?` : ""} tone={pending?.tone === "quiet" ? "forest" : pending?.tone} busy={busy}
        confirmLabel={pending ? (pending.to === "confirmed" ? "Yes, confirm" : `Yes, ${pending.to === "completed" ? "mark completed" : pending.to.replace(/ed$/, "")}`) : ""}
        onConfirm={() => changeStatus(pending.to)} onCancel={() => setPending(null)}>
        <p>Change {b.reference} from {b.status} to <strong>{pending?.to}</strong>?</p>
        {pending?.to === "confirmed" && <p>This records the booking as confirmed and counts the guests against the capacity of that date or departure. If the departure is full, the database will refuse it. The customer is then emailed.</p>}
        {["rejected", "cancelled", "completed"].includes(pending?.to) && <p>This can't be undone.</p>}
      </ConfirmDialog>
    </>
  );
}

function Item({ k, v }) {
  return <div className="min-w-0"><dt className="text-xs font-bold uppercase tracking-wider text-forest-700">{k}</dt><dd className="break-words text-forest-900">{v || "—"}</dd></div>;
}
