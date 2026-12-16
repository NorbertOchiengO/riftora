import { useEffect, useState } from "react";
import { supabase } from "../../../lib/supabase.js";
import { Btn, FormField, Modal, Notice, inputCls, todayISO, useToast } from "../ui.jsx";
import { errText } from "./shared.jsx";
import { experiences as builtIn } from "../../../data/experiences.js";

const blank = { experience_id: "", name: "", departure_date: "", return_date: "", departure_location: "", meeting_point: "", meeting_time: "", capacity: "10", public_notes: "", status: "planning" };

/** Create or edit a departure. Status changes happen from the departure page, where only valid moves are offered. */
export function DepartureForm({ open, onClose, departure, onSaved }) {
  const toast = useToast();
  const [exps, setExps] = useState([]);
  const [f, setF] = useState(blank);
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const editing = !!departure;

  useEffect(() => {
    if (!open) return;
    setErrs({});
    setF(departure ? { ...blank, ...Object.fromEntries(Object.entries(departure).map(([k, v]) => [k, v ?? ""])), meeting_time: (departure.meeting_time ?? "").slice(0, 5), capacity: String(departure.capacity) } : blank);
    supabase.from("experiences").select("id, title, category_slug, status, booking_mode").eq("status", "published").in("booking_mode", ["booking", "both"]).order("title")
      .then(({ data }) => setExps(data ?? []));
  }, [open, departure]);

  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));
  const exp = exps.find((x) => x.id === f.experience_id);

  async function save(e) {
    e.preventDefault();
    const fe = {};
    if (!editing && !exp) fe.experience_id = "Choose an experience.";
    if (!f.departure_date) fe.departure_date = "Choose the departure date.";
    else if (!editing && f.departure_date < todayISO()) fe.departure_date = "The date can't be in the past.";
    if (f.return_date && f.departure_date && f.return_date < f.departure_date) fe.return_date = "The return date can't be before departure.";
    const cap = Number(f.capacity);
    if (!Number.isInteger(cap) || cap < 1 || cap > 5000) fe.capacity = "Enter a whole number of places (1 to 5000).";
    setErrs(fe);
    if (Object.keys(fe).length) return;
    const row = { name: f.name.trim() || null, departure_date: f.departure_date, return_date: f.return_date || null, departure_location: f.departure_location.trim() || null, meeting_point: f.meeting_point.trim() || null, meeting_time: f.meeting_time || null, capacity: cap, public_notes: f.public_notes.trim() || null };
    setBusy(true);
    const { error } = editing
      ? await supabase.from("trip_departures").update(row).eq("id", departure.id)
      : await supabase.from("trip_departures").insert({ ...row, experience_id: exp.id, experience_title: exp.title, activity_category: exp.category_slug ?? null, status: f.status });
    setBusy(false);
    if (error) { setErrs({ form: errText(error) }); return; }
    toast.success(editing ? "Departure updated." : "Departure created.");
    onSaved?.(); onClose();
  }

  return (
    <Modal open={open} onClose={onClose} title={editing ? "Edit departure" : "New departure"} footer={<><Btn tone="quiet" onClick={onClose}>Cancel</Btn><Btn form="dep-form" type="submit" loading={busy}>{editing ? "Save changes" : "Create departure"}</Btn></>}>
      <form id="dep-form" onSubmit={save} noValidate className="grid gap-3 sm:grid-cols-2">
        {errs.form && <div className="sm:col-span-2"><Notice tone="error">{errs.form}</Notice></div>}
        <div className="sm:col-span-2">
          {editing ? <p className="text-sm text-forest-800"><span className="font-semibold">Experience:</span> {departure.experience_title}</p> : (
            <FormField id="d-exp" label="Experience" error={errs.experience_id} required hint={exps.length ? undefined : "Only published experiences that take bookings appear here."}>
              <select id="d-exp" value={f.experience_id} onChange={set("experience_id")} className={inputCls(errs.experience_id)}>
                <option value="">Choose…</option>{exps.map((x) => <option key={x.id} value={x.id}>{x.title ?? builtIn.find((b) => b.id === x.id)?.title ?? x.id}</option>)}
              </select>
            </FormField>
          )}
        </div>
        <div className="sm:col-span-2"><FormField id="d-name" label="Departure name (optional)"><input id="d-name" maxLength={120} value={f.name} onChange={set("name")} placeholder="e.g. December group trip" className={inputCls()} /></FormField></div>
        <FormField id="d-date" label="Departure date" error={errs.departure_date} required><input id="d-date" type="date" value={f.departure_date} onChange={set("departure_date")} className={inputCls(errs.departure_date)} /></FormField>
        <FormField id="d-ret" label="Return date" error={errs.return_date}><input id="d-ret" type="date" value={f.return_date} onChange={set("return_date")} className={inputCls(errs.return_date)} /></FormField>
        <FormField id="d-cap" label="Capacity (travellers)" error={errs.capacity} required hint={editing ? "Can't go below the travellers already confirmed." : undefined}><input id="d-cap" type="number" min="1" value={f.capacity} onChange={set("capacity")} className={inputCls(errs.capacity)} /></FormField>
        {!editing && <FormField id="d-status" label="Start as"><select id="d-status" value={f.status} onChange={set("status")} className={inputCls()}><option value="planning">Planning (not bookable)</option><option value="open">Open for bookings</option></select></FormField>}
        <FormField id="d-loc" label="Departing from"><input id="d-loc" maxLength={200} value={f.departure_location} onChange={set("departure_location")} className={inputCls()} /></FormField>
        <FormField id="d-meet" label="Meeting point"><input id="d-meet" maxLength={300} value={f.meeting_point} onChange={set("meeting_point")} className={inputCls()} /></FormField>
        <FormField id="d-time" label="Meeting time"><input id="d-time" type="time" value={f.meeting_time} onChange={set("meeting_time")} className={inputCls()} /></FormField>
        <div className="sm:col-span-2"><FormField id="d-notes" label="Notes shown to travellers" hint="Don't put private information here."><textarea id="d-notes" rows={2} maxLength={1000} value={f.public_notes} onChange={set("public_notes")} className={inputCls()} /></FormField></div>
      </form>
    </Modal>
  );
}
