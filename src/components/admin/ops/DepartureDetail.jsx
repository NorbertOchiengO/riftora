import { useState } from "react";
import { ArrowLeft, Mail, Pencil } from "lucide-react";
import { supabase } from "../../../lib/supabase.js";
import { callStaffFunction, NEXT_STATUS, STATUS_LABEL } from "../../../lib/opsApi.js";
import { Btn, Card, ConfirmDialog, FormField, Notice, Spinner, StatusBadge, fmtDate, inputCls, useRows, useToast } from "../ui.jsx";
import { useSearchParams } from "../../../lib/router.jsx";
import { DepartureForm } from "./DepartureForm.jsx";
import { ManifestTab } from "./ManifestTab.jsx";
import { GuidesTab } from "./GuidesTab.jsx";
import { ItineraryTab } from "./ItineraryTab.jsx";
import { ChecklistTab } from "./ChecklistTab.jsx";
import { dateRange, errText, fmtTime } from "./shared.jsx";

const TABS = [["manifest", "Manifest"], ["guides", "Guides"], ["itinerary", "Itinerary"], ["checklist", "Checklist"], ["notes", "Notes"]];

export function DepartureDetail({ id, can, onBack, onChanged }) {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(([k]) => k === params.get("dt")) ? params.get("dt") : "manifest";
  const { rows, error, reload } = useRows(() => supabase.rpc("departures_overview", { p_from: null, p_to: null, p_statuses: null, p_experience: null }), [id]);
  const [edit, setEdit] = useState(false);
  const [change, setChange] = useState(null); // target status awaiting confirmation
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (rows === null) return <Spinner />;
  const d = rows.find((r) => r.id === id);
  if (!d) return <div className="space-y-3"><Btn tone="quiet" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" /> All departures</Btn><Notice tone="warn">That departure wasn't found, or you don't have access to it.</Notice></div>;

  const next = can.operations ? NEXT_STATUS[d.status] ?? [] : [];
  const closed = ["completed", "cancelled"].includes(d.status);
  const remaining = d.capacity - d.confirmed_guests;
  const refresh = () => { reload(); onChanged?.(); };

  async function applyStatus() {
    setBusy(true);
    const patch = { status: change };
    if (change === "cancelled") patch.cancelled_reason = reason.trim() || null;
    const { error: err } = await supabase.from("trip_departures").update(patch).eq("id", d.id);
    setBusy(false);
    if (err) { toast.error(errText(err)); setChange(null); return; }
    toast.success(`Status is now ${STATUS_LABEL[change]}.`);
    setChange(null); setReason(""); refresh();
    if (change === "cancelled") setNotice("cancelled");
  }
  async function notify(kind) {
    setBusy(true);
    try {
      const r = await callStaffFunction("departure-notify", { departureId: d.id, kind });
      if (r.reason === "email_not_configured") toast.info("Email isn't configured on the server, so nothing was sent.");
      else toast.success(`${r.sent} email${r.sent === 1 ? "" : "s"} sent${r.duplicate ? `, ${r.duplicate} already sent before` : ""}${r.failed ? `, ${r.failed} failed` : ""}.`);
    } catch (e) { toast.error(e.message); }
    setBusy(false);
  }

  return (
    <div className="space-y-5">
      <Btn tone="quiet" size="sm" onClick={onBack}><ArrowLeft size={15} aria-hidden="true" /> All departures</Btn>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-xl font-extrabold text-forest-900">{d.experience_title}{d.name ? ` · ${d.name}` : ""}</h2>
            <p className="mt-1 text-sm text-forest-800">{dateRange(fmtDate(d.departure_date), d.return_date ? fmtDate(d.return_date) : null)}{d.departure_location ? ` · from ${d.departure_location}` : ""}</p>
            {(d.meeting_point || d.meeting_time) && <p className="text-sm text-forest-700">Meet: {d.meeting_point}{d.meeting_time ? ` at ${fmtTime(d.meeting_time)}` : ""}</p>}
          </div>
          <div className="flex items-center gap-2"><StatusBadge status={d.status} />{can.operations && !closed && <Btn tone="quiet" size="sm" onClick={() => setEdit(true)}><Pencil size={14} aria-hidden="true" /> Edit</Btn>}</div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div><dt className="text-xs font-bold uppercase text-forest-700">Capacity</dt><dd className="font-bold">{d.capacity}</dd></div>
          <div><dt className="text-xs font-bold uppercase text-forest-700">Confirmed</dt><dd className="font-bold">{d.confirmed_guests}</dd></div>
          <div><dt className="text-xs font-bold uppercase text-forest-700">Places left</dt><dd className="font-bold" data-testid="places-left">{remaining}</dd></div>
          <div><dt className="text-xs font-bold uppercase text-forest-700">Awaiting decision</dt><dd className="font-bold">{d.pending_guests}</dd></div>
        </dl>
        {can.operations && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-forest-800/10 pt-4">
            {next.length === 0 ? <p className="text-sm text-forest-700">{closed ? `This departure is ${d.status} and can't be changed.` : "No status changes available."}</p> : (
              <>
                <span className="text-sm font-semibold text-forest-800">Move to:</span>
                {next.map((s) => <Btn key={s} size="sm" tone={s === "cancelled" ? "clay" : "quiet"} onClick={() => { setReason(""); setChange(s); }}>{STATUS_LABEL[s]}</Btn>)}
              </>
            )}
            {!closed && <Btn tone="ghost" size="sm" className="ml-auto" loading={busy} onClick={() => notify("changed")}><Mail size={14} aria-hidden="true" /> Email travellers about changes</Btn>}
            {!closed && ["confirmed", "preparation"].includes(d.status) && <Btn tone="ghost" size="sm" loading={busy} onClick={() => notify("reminder")}><Mail size={14} aria-hidden="true" /> Send reminder</Btn>}
            {d.status === "cancelled" && <Btn tone="gold" size="sm" className="ml-auto" loading={busy} onClick={() => notify("cancelled")}><Mail size={14} aria-hidden="true" /> Email travellers about cancellation</Btn>}
          </div>
        )}
        {notice === "cancelled" && <div className="mt-3"><Notice tone="info">Bookings on this departure are not cancelled automatically. Review them in Bookings, then email the travellers using the button above.</Notice></div>}
      </Card>

      <div role="tablist" aria-label="Departure sections" className="flex flex-wrap gap-2">
        {TABS.filter(([k]) => k !== "notes" || can.operations).map(([k, l]) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setParams({ dt: k })} className={`rounded-full border px-4 py-1.5 text-sm font-semibold ${tab === k ? "border-forest-800 bg-forest-800 text-sand-50" : "border-forest-800/30 text-forest-800 hover:bg-forest-800/5"}`}>{l}</button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === "manifest" && <ManifestTab departure={d} can={can} />}
        {tab === "guides" && (can.operations ? <GuidesTab departure={d} can={can} onChanged={refresh} /> : <Notice tone="info">Guide assignments are visible to operations staff.</Notice>)}
        {tab === "itinerary" && (can.operations ? <ItineraryTab departure={d} /> : <Notice tone="info">Itineraries are visible to operations staff.</Notice>)}
        {tab === "checklist" && (can.operations ? <ChecklistTab departure={d} onChanged={refresh} /> : <Notice tone="info">Checklists are visible to operations staff.</Notice>)}
        {tab === "notes" && can.operations && <OpsNotes departureId={d.id} />}
      </div>

      <DepartureForm open={edit} onClose={() => setEdit(false)} departure={d} onSaved={refresh} />
      <ConfirmDialog open={!!change} title={`Move to “${STATUS_LABEL[change] ?? ""}”?`} tone={change === "cancelled" ? "clay" : "forest"} confirmLabel={change === "cancelled" ? "Cancel departure" : "Confirm change"} busy={busy} onCancel={() => setChange(null)} onConfirm={applyStatus}>
        {change === "cancelled" ? (
          <>
            <p>A cancelled departure can't be reopened. Travellers aren't emailed automatically.</p>
            <FormField id="cancel-reason" label="Reason (optional)"><input id="cancel-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls()} /></FormField>
          </>
        ) : change === "completed" ? <p>Confirmed bookings on this departure will be marked completed. This can't be undone.</p> : <p>Current status: {STATUS_LABEL[d.status]}.</p>}
      </ConfirmDialog>
    </div>
  );
}

function OpsNotes({ departureId }) {
  const toast = useToast();
  const { rows, error, reload } = useRows(() => supabase.from("departure_ops_notes").select("notes, updated_at").eq("departure_id", departureId), [departureId]);
  const [text, setText] = useState(null);
  const [busy, setBusy] = useState(false);
  if (error) return <Notice tone="error">{error}</Notice>;
  if (rows === null) return <Spinner />;
  const value = text ?? rows[0]?.notes ?? "";
  async function save() {
    setBusy(true);
    const { error: err } = await supabase.from("departure_ops_notes").upsert({ departure_id: departureId, notes: value.trim() || null });
    setBusy(false);
    if (err) { toast.error(errText(err)); return; }
    toast.success("Notes saved."); setText(null); reload();
  }
  return (
    <div className="space-y-3">
      <Notice tone="info">Private to operations staff. Never shown to travellers or booking staff.</Notice>
      <label className="block text-sm font-semibold text-forest-800">Operations notes
        <textarea rows={6} maxLength={4000} value={value} onChange={(e) => setText(e.target.value)} className={`${inputCls()} mt-1`} />
      </label>
      <Btn onClick={save} loading={busy} disabled={text === null}>Save notes</Btn>
    </div>
  );
}
