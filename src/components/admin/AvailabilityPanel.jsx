import { useEffect, useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { supabase } from "../../lib/supabase.js";
import { useAuth } from "../../lib/auth.jsx";
import { experiences as builtIn } from "../../data/experiences.js";
import {
  Btn, Card, ConfirmDialog, EmptyState, FormField, Modal, Notice, PageHeader, Pills, Spinner, TableWrap, fmtDate, inputCls, td, th, todayISO, useRows, useToast,
} from "./ui.jsx";

const iso = (d) => d.toLocaleDateString("en-CA");
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00`); d.setDate(d.getDate() + n); return iso(d); };
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function friendly(error) {
  const m = error?.message ?? "";
  if (/confirmed|capacity|guests/i.test(m)) return m.replace(/^.*?:\s*/, "");
  if (error?.code === "42501" || /permission|policy/i.test(m)) return "You don't have permission to change availability.";
  return "That wasn't saved. Check the values and try again.";
}

export function AvailabilityPanel() {
  const auth = useAuth();
  const canEdit = auth.can.experiences;
  const toast = useToast();
  const exps = useRows(() => supabase.from("experiences").select("id, title, status, booking_mode"));
  const options = useMemo(() => {
    const byId = new Map((exps.rows ?? []).map((r) => [r.id, r]));
    const list = builtIn.map((b) => ({ id: b.id, title: byId.get(b.id)?.title ?? b.title }));
    for (const r of exps.rows ?? []) if (!builtIn.some((b) => b.id === r.id)) list.push({ id: r.id, title: r.title ?? r.id });
    return list;
  }, [exps.rows]);
  const [expId, setExpId] = useState("");
  const [view, setView] = useState("calendar");
  const [month, setMonth] = useState(() => iso(new Date()).slice(0, 7));
  const [edit, setEdit] = useState(null); // { date, row }
  const [adding, setAdding] = useState(false);
  useEffect(() => { if (!expId && options.length) setExpId(options[0].id); }, [options, expId]);

  const first = `${month}-01`;
  const last = iso(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0));
  const from = view === "calendar" ? first : todayISO();
  const to = view === "calendar" ? last : addDays(todayISO(), 180);
  const { rows, error, reload } = useRows(
    () => (expId ? supabase.rpc("availability_overview", { p_experience: expId, p_from: from, p_to: to }) : Promise.resolve({ data: [] })),
    [expId, from, to],
  );
  const byDate = new Map((rows ?? []).map((r) => [r.on_date, r]));
  const shiftMonth = (n) => { const d = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + n, 1); setMonth(iso(d).slice(0, 7)); };

  const cells = useMemo(() => {
    const start = new Date(`${first}T00:00:00`);
    const lead = (start.getDay() + 6) % 7;
    const days = Number(last.slice(8));
    return [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  }, [month, first, last]);

  const upcoming = (rows ?? []).filter((r) => r.on_date >= todayISO());

  return (
    <section className="space-y-4">
      <PageHeader title="Availability" subtitle="Dates a booking request can be made for, and how many guests each date takes. The database refuses to confirm more guests than a date's capacity.">
        <Btn tone="quiet" onClick={reload}>Refresh</Btn>
        {canEdit && <Btn tone="gold" disabled={!expId} onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" /> Add dates</Btn>}
      </PageHeader>
      {!canEdit && <Notice tone="info">You can see availability but only experience managers can change it.</Notice>}
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-[14rem] flex-1 sm:max-w-sm">
          <label htmlFor="av-exp" className="mb-1 block text-sm font-semibold text-forest-800">Experience</label>
          <select id="av-exp" value={expId} onChange={(e) => setExpId(e.target.value)} className={inputCls()}>{options.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}</select>
        </div>
        <Pills label="View" value={view} onChange={setView} options={[{ value: "calendar", label: "Calendar" }, { value: "list", label: "List" }]} />
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {rows === null && !error && <Spinner />}

      {rows && view === "calendar" && (
        <Card>
          <div className="mb-4 flex items-center justify-between">
            <Btn tone="quiet" size="sm" onClick={() => shiftMonth(-1)} aria-label="Previous month"><ChevronLeft size={16} aria-hidden="true" /></Btn>
            <h2 className="text-lg font-bold text-forest-900" aria-live="polite">{new Date(`${first}T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</h2>
            <Btn tone="quiet" size="sm" onClick={() => shiftMonth(1)} aria-label="Next month"><ChevronRight size={16} aria-hidden="true" /></Btn>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-xs font-bold uppercase tracking-wide text-forest-700" aria-hidden="true">{DOW.map((d) => <div key={d} className="py-1">{d}</div>)}</div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {cells.map((d, i) => {
              if (!d) return <div key={`e${i}`} />;
              const r = byDate.get(d);
              const full = r && r.capacity != null && r.confirmed_guests >= r.capacity;
              const label = `${fmtDate(d)}${r ? `, ${r.is_open ? "open" : "closed"}${r.capacity != null ? `, ${r.confirmed_guests} of ${r.capacity} guests confirmed` : ""}` : ", not scheduled"}`;
              const cls = !r ? "border-forest-800/10 text-forest-700 hover:bg-forest-800/5" : !r.is_open ? "border-forest-800/20 bg-forest-800/10 text-forest-700" : full ? "border-clay-400 bg-clay-100 text-clay-800" : "border-forest-800 bg-forest-100 text-forest-900";
              return (
                <button key={d} type="button" disabled={!canEdit && !r} onClick={() => setEdit({ date: d, row: r ?? null })} aria-label={label}
                  className={`flex min-h-[3.75rem] flex-col items-center justify-start rounded-lg border p-1 text-xs sm:min-h-[4.5rem] sm:p-1.5 ${cls} ${d === todayISO() ? "ring-2 ring-gold-400" : ""}`}>
                  <span className="text-sm font-bold">{Number(d.slice(8))}</span>
                  {r && <span className="mt-0.5 hidden leading-tight sm:block">{r.is_open ? (r.capacity != null ? `${r.confirmed_guests}/${r.capacity}` : "Open") : "Closed"}</span>}
                  {r && r.pending_guests > 0 && <span className="hidden text-[10px] font-semibold text-gold-800 sm:block">{r.pending_guests} pending</span>}
                </button>
              );
            })}
          </div>
          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-xs text-forest-700">
            <li><span className="mr-1.5 inline-block h-3 w-3 rounded border border-forest-800 bg-forest-100 align-middle" />Open</li>
            <li><span className="mr-1.5 inline-block h-3 w-3 rounded border border-clay-400 bg-clay-100 align-middle" />Full</li>
            <li><span className="mr-1.5 inline-block h-3 w-3 rounded border border-forest-800/20 bg-forest-800/10 align-middle" />Closed</li>
            <li>Numbers: confirmed guests / capacity</li>
          </ul>
        </Card>
      )}

      {rows && view === "list" && (upcoming.length === 0
        ? <EmptyState icon={CalendarDays} title="No scheduled dates" action={canEdit ? <Btn tone="gold" onClick={() => setAdding(true)}>Add dates</Btn> : null}>Nothing is scheduled for this experience in the next 6 months.</EmptyState>
        : (
          <TableWrap label="Scheduled dates">
            <thead><tr><th className={th}>Date</th><th className={th}>Status</th><th className={th}>Capacity</th><th className={th}>Confirmed</th><th className={th}>Pending</th><th className={th}>Note</th><th className={th}><span className="sr-only">Actions</span></th></tr></thead>
            <tbody className="divide-y divide-forest-800/10">
              {upcoming.map((r) => (
                <tr key={r.id}>
                  <td className={td + " whitespace-nowrap font-semibold"}>{fmtDate(r.on_date)}</td>
                  <td className={td}>{r.is_open ? (r.capacity != null && r.confirmed_guests >= r.capacity ? "Full" : "Open") : "Closed"}</td>
                  <td className={td}>{r.capacity ?? "No limit"}</td>
                  <td className={td}>{r.confirmed_guests} guests · {r.confirmed_bookings} booking{r.confirmed_bookings === 1 ? "" : "s"}</td>
                  <td className={td}>{r.pending_guests}</td>
                  <td className={td}>{r.note ?? "—"}</td>
                  <td className={td}>{canEdit && <Btn tone="quiet" size="sm" onClick={() => setEdit({ date: r.on_date, row: r })}>Edit</Btn>}</td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ))}
      {edit && <DateModal expId={expId} edit={edit} canEdit={canEdit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); toast.success("Availability updated."); }} />}
      {adding && <AddDatesModal expId={expId} onClose={() => setAdding(false)} onSaved={(n) => { setAdding(false); reload(); toast.success(`${n} date${n === 1 ? "" : "s"} saved.`); }} />}
    </section>
  );
}

function DateModal({ expId, edit: { date, row }, canEdit, onClose, onSaved }) {
  const [capacity, setCapacity] = useState(row?.capacity ?? "");
  const [open, setOpen] = useState(row?.is_open ?? true);
  const [note, setNote] = useState(row?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const cap = String(capacity).trim();
  const capErr = cap !== "" && (!/^\d+$/.test(cap) || Number(cap) < 1 || Number(cap) > 5000) ? "Whole number from 1 to 5000, or leave empty for no limit." : null;
  const lowErr = !capErr && cap !== "" && row && Number(cap) < row.confirmed_guests ? `${row.confirmed_guests} guests are already confirmed, so capacity can't go below that.` : null;

  async function save() {
    if (capErr || lowErr) return;
    setBusy(true); setErr(null);
    const payload = { experience_id: expId, on_date: date, capacity: cap === "" ? null : Number(cap), is_open: open, note: note.trim() || null };
    const { error } = row
      ? await supabase.from("experience_availability").update({ capacity: payload.capacity, is_open: open, note: payload.note }).eq("id", row.id)
      : await supabase.from("experience_availability").insert(payload);
    setBusy(false);
    if (error) setErr(friendly(error)); else onSaved();
  }
  async function remove() {
    setBusy(true);
    const { error } = await supabase.from("experience_availability").delete().eq("id", row.id);
    setBusy(false); setConfirmRemove(false);
    if (error) setErr(friendly(error)); else onSaved();
  }
  return (
    <>
      <Modal open={!confirmRemove} onClose={onClose} size="sm" title={fmtDate(date)}
        footer={<>{canEdit && row && <Btn tone="clay" onClick={() => setConfirmRemove(true)}>Remove date</Btn>}<Btn tone="quiet" onClick={onClose}>{canEdit ? "Cancel" : "Close"}</Btn>{canEdit && <Btn tone="gold" loading={busy} onClick={save} disabled={!!capErr || !!lowErr}>Save</Btn>}</>}>
        <div className="space-y-4">
          {row && <p className="text-sm text-forest-800">{row.confirmed_guests} guests confirmed across {row.confirmed_bookings} booking(s); {row.pending_guests} guests pending.</p>}
          <FormField id="av-cap" label="Capacity (guests)" error={capErr ?? lowErr} hint="Leave empty for no limit."><input id="av-cap" inputMode="numeric" value={capacity} disabled={!canEdit} onChange={(e) => setCapacity(e.target.value)} className={inputCls(capErr || lowErr)} /></FormField>
          <label className="flex items-center gap-2.5 text-sm font-semibold text-forest-800"><input type="checkbox" checked={open} disabled={!canEdit} onChange={(e) => setOpen(e.target.checked)} className="h-4 w-4 accent-[#0F3D3A]" /> Open for booking requests</label>
          <FormField id="av-note" label="Note"><input id="av-note" maxLength={300} value={note} disabled={!canEdit} onChange={(e) => setNote(e.target.value)} className={inputCls()} /></FormField>
          {err && <Notice tone="error">{err}</Notice>}
        </div>
      </Modal>
      <ConfirmDialog open={confirmRemove} title="Remove this date?" tone="clay" confirmLabel="Remove date" busy={busy} onConfirm={remove} onCancel={() => setConfirmRemove(false)}>
        <p>{fmtDate(date)} will no longer be offered. A date with confirmed bookings can't be removed.</p>
      </ConfirmDialog>
    </>
  );
}

function AddDatesModal({ expId, onClose, onSaved }) {
  const [from, setFrom] = useState(todayISO());
  const [to, setTo] = useState(todayISO());
  const [days, setDays] = useState([true, true, true, true, true, true, true]);
  const [capacity, setCapacity] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const dates = useMemo(() => {
    if (!from || !to || to < from) return [];
    const out = [];
    for (let d = from, n = 0; d <= to && n < 366; d = addDays(d, 1), n++) {
      if (days[(new Date(`${d}T00:00:00`).getDay() + 6) % 7]) out.push(d);
    }
    return out;
  }, [from, to, days]);
  const cap = String(capacity).trim();
  const capErr = cap !== "" && (!/^\d+$/.test(cap) || Number(cap) < 1 || Number(cap) > 5000) ? "Whole number from 1 to 5000, or leave empty." : null;
  const rangeErr = to < from ? "The end date must be on or after the start date." : null;

  async function save() {
    if (!dates.length || capErr || rangeErr) return;
    setBusy(true); setErr(null);
    const rows = dates.map((on_date) => ({ experience_id: expId, on_date, capacity: cap === "" ? null : Number(cap), is_open: true }));
    // Existing dates are skipped (never overwritten) so confirmed bookings can't be disturbed.
    const { data, error } = await supabase.from("experience_availability").upsert(rows, { onConflict: "experience_id,on_date", ignoreDuplicates: true }).select("id");
    setBusy(false);
    if (error) setErr(friendly(error)); else onSaved(data?.length ?? 0);
  }
  return (
    <Modal open onClose={onClose} size="md" title="Add dates"
      footer={<><Btn tone="quiet" onClick={onClose}>Cancel</Btn><Btn tone="gold" loading={busy} disabled={!dates.length || !!capErr || !!rangeErr} onClick={save}>Add {dates.length || ""} date{dates.length === 1 ? "" : "s"}</Btn></>}>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="ad-from" label="From"><input id="ad-from" type="date" min={todayISO()} value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls()} /></FormField>
          <FormField id="ad-to" label="To" error={rangeErr}><input id="ad-to" type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} className={inputCls(rangeErr)} /></FormField>
        </div>
        <fieldset><legend className="mb-1 text-sm font-semibold text-forest-800">Days of the week</legend>
          <div className="flex flex-wrap gap-2">{DOW.map((d, i) => <label key={d} className="flex items-center gap-1.5 rounded-full border border-forest-800/25 px-3 py-1.5 text-sm font-semibold text-forest-800"><input type="checkbox" checked={days[i]} onChange={() => setDays((p) => p.map((v, k) => (k === i ? !v : v)))} className="accent-[#0F3D3A]" />{d}</label>)}</div>
        </fieldset>
        <FormField id="ad-cap" label="Capacity per date (guests)" error={capErr} hint="Leave empty for no limit. Dates that already exist are left unchanged."><input id="ad-cap" inputMode="numeric" value={capacity} onChange={(e) => setCapacity(e.target.value)} className={inputCls(capErr)} /></FormField>
        <p className="text-sm text-forest-700">{dates.length} date{dates.length === 1 ? "" : "s"} selected{dates.length >= 366 ? " (limit of 366 per batch)" : ""}.</p>
        {err && <Notice tone="error">{err}</Notice>}
      </div>
    </Modal>
  );
}
