import { useMemo, useState } from "react";
import { Eye, Pencil, Plus, Trash2 } from "lucide-react";
import { supabase } from "../../../lib/supabase.js";
import { Btn, ConfirmDialog, EmptyState, FormField, Modal, Notice, Spinner, fmtDate, inputCls, useRows, useToast } from "../ui.jsx";
import { errText, fmtTime } from "./shared.jsx";

const COLS = "id, day_number, on_date, title, description, location, start_time, instructions, internal_notes, customer_visible";
const blank = (day = 1) => ({ day_number: day, on_date: "", title: "", description: "", location: "", start_time: "", instructions: "", internal_notes: "", customer_visible: true });

export function ItineraryTab({ departure }) {
  const toast = useToast();
  const closed = ["completed", "cancelled"].includes(departure.status);
  const { rows, error, reload } = useRows(() => supabase.from("departure_itinerary_items").select(COLS).eq("departure_id", departure.id).order("day_number").order("start_time", { nullsFirst: false }), [departure.id]);
  const [edit, setEdit] = useState(null);
  const [del, setDel] = useState(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [errs, setErrs] = useState({});

  const days = useMemo(() => {
    const m = new Map();
    (rows ?? []).forEach((r) => m.set(r.day_number, [...(m.get(r.day_number) ?? []), r]));
    return [...m.entries()].sort((a, b) => a[0] - b[0]);
  }, [rows]);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (rows === null) return <Spinner />;

  async function save(e) {
    e.preventDefault();
    const fe = {};
    if (!edit.title.trim()) fe.title = "Give this item a title.";
    const day = Number(edit.day_number);
    if (!Number.isInteger(day) || day < 1 || day > 60) fe.day_number = "Day must be 1 to 60.";
    setErrs(fe);
    if (Object.keys(fe).length) return;
    const row = { day_number: day, on_date: edit.on_date || null, title: edit.title.trim(), description: edit.description.trim() || null, location: edit.location.trim() || null, start_time: edit.start_time || null, instructions: edit.instructions.trim() || null, internal_notes: edit.internal_notes.trim() || null, customer_visible: !!edit.customer_visible };
    setBusy(true);
    const { error: err } = edit.id ? await supabase.from("departure_itinerary_items").update(row).eq("id", edit.id) : await supabase.from("departure_itinerary_items").insert({ ...row, departure_id: departure.id });
    setBusy(false);
    if (err) { toast.error(errText(err)); return; }
    toast.success("Itinerary saved."); setEdit(null); reload();
  }
  async function remove() {
    setBusy(true);
    const { error: err } = await supabase.from("departure_itinerary_items").delete().eq("id", del.id);
    setBusy(false); setDel(null);
    if (err) { toast.error(errText(err)); return; }
    toast.success("Item removed."); reload();
  }
  const set = (k) => (e) => setEdit((s) => ({ ...s, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {!closed && <Btn onClick={() => { setErrs({}); setEdit(blank((days.at(-1)?.[0] ?? 0) + (days.length ? 0 : 1) || 1)); }}><Plus size={16} aria-hidden="true" /> Add itinerary item</Btn>}
        <Btn tone="quiet" onClick={() => setPreview((p) => !p)} aria-pressed={preview}><Eye size={16} aria-hidden="true" /> {preview ? "Back to editing" : "Preview"}</Btn>
      </div>
      {days.length === 0 && <EmptyState title="No itinerary yet">Add the day-by-day plan for this departure.</EmptyState>}
      {preview ? (
        <div aria-label="Itinerary preview" className="space-y-5 rounded-2xl border border-forest-800/10 bg-white p-5">
          <p className="text-xs text-forest-700">Preview of what a traveller-facing itinerary would show. Internal notes and items marked staff-only are left out. Nothing is published to customers yet.</p>
          {days.map(([d, items]) => {
            const vis = items.filter((i) => i.customer_visible);
            if (!vis.length) return null;
            return (
              <section key={d}>
                <h3 className="text-lg font-extrabold text-forest-900">Day {d}{vis[0].on_date ? ` · ${fmtDate(vis[0].on_date)}` : ""}</h3>
                <ol className="mt-2 space-y-3 border-l-2 border-gold-400 pl-4">
                  {vis.map((i) => (
                    <li key={i.id}><p className="font-bold text-forest-900">{fmtTime(i.start_time) && <span className="mr-2 text-forest-700">{fmtTime(i.start_time)}</span>}{i.title}</p>
                      {i.location && <p className="text-sm text-forest-700">{i.location}</p>}
                      {i.description && <p className="text-sm text-forest-800">{i.description}</p>}
                      {i.instructions && <p className="mt-1 text-sm font-medium text-forest-900">Please note: {i.instructions}</p>}</li>
                  ))}
                </ol>
              </section>
            );
          })}
        </div>
      ) : days.map(([d, items]) => (
        <section key={d} aria-label={`Day ${d}`} className="rounded-2xl border border-forest-800/10 bg-white p-4">
          <h3 className="font-bold text-forest-900">Day {d}{items[0].on_date ? ` · ${fmtDate(items[0].on_date)}` : ""}</h3>
          <ul className="mt-2 divide-y divide-forest-800/10">
            {items.map((i) => (
              <li key={i.id} className="flex flex-wrap items-start justify-between gap-3 py-2.5">
                <div className="min-w-0 text-sm">
                  <p className="font-semibold text-forest-900">{fmtTime(i.start_time) && <span className="mr-2 font-mono text-xs text-forest-700">{fmtTime(i.start_time)}</span>}{i.title}{!i.customer_visible && <span className="ml-2 rounded-full bg-sand-300 px-2 py-0.5 text-xs">Staff only</span>}</p>
                  {i.location && <p className="text-forest-700">{i.location}</p>}
                  {i.description && <p className="text-forest-800">{i.description}</p>}
                  {i.instructions && <p className="text-forest-800"><em>Instructions:</em> {i.instructions}</p>}
                  {i.internal_notes && <p className="text-forest-700"><em>Internal:</em> {i.internal_notes}</p>}
                </div>
                {!closed && <div className="flex gap-1"><Btn tone="ghost" size="sm" aria-label={`Edit ${i.title}`} onClick={() => { setErrs({}); setEdit({ ...blank(), ...Object.fromEntries(Object.entries(i).map(([k, v]) => [k, v ?? (k === "customer_visible" ? true : "")])), start_time: fmtTime(i.start_time) }); }}><Pencil size={15} aria-hidden="true" /></Btn><Btn tone="ghost" size="sm" aria-label={`Delete ${i.title}`} onClick={() => setDel(i)}><Trash2 size={15} aria-hidden="true" /></Btn></div>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "Edit itinerary item" : "Add itinerary item"} footer={<><Btn tone="quiet" onClick={() => setEdit(null)}>Cancel</Btn><Btn form="itin-form" type="submit" loading={busy}>Save</Btn></>}>
        {edit && (
          <form id="itin-form" onSubmit={save} noValidate className="grid gap-3 sm:grid-cols-2">
            <FormField id="it-day" label="Day" error={errs.day_number} required><input id="it-day" type="number" min="1" max="60" value={edit.day_number} onChange={set("day_number")} className={inputCls(errs.day_number)} /></FormField>
            <FormField id="it-date" label="Date (optional)"><input id="it-date" type="date" value={edit.on_date} onChange={set("on_date")} className={inputCls()} /></FormField>
            <div className="sm:col-span-2"><FormField id="it-title" label="Title" error={errs.title} required><input id="it-title" maxLength={160} value={edit.title} onChange={set("title")} className={inputCls(errs.title)} /></FormField></div>
            <FormField id="it-loc" label="Location"><input id="it-loc" maxLength={200} value={edit.location} onChange={set("location")} className={inputCls()} /></FormField>
            <FormField id="it-time" label="Start time"><input id="it-time" type="time" value={edit.start_time} onChange={set("start_time")} className={inputCls()} /></FormField>
            <div className="sm:col-span-2"><FormField id="it-desc" label="Description"><textarea id="it-desc" rows={3} maxLength={2000} value={edit.description} onChange={set("description")} className={inputCls()} /></FormField></div>
            <div className="sm:col-span-2"><FormField id="it-ins" label="Instructions for travellers"><textarea id="it-ins" rows={2} maxLength={1000} value={edit.instructions} onChange={set("instructions")} className={inputCls()} /></FormField></div>
            <div className="sm:col-span-2"><FormField id="it-int" label="Internal notes (staff only)"><textarea id="it-int" rows={2} maxLength={1000} value={edit.internal_notes} onChange={set("internal_notes")} className={inputCls()} /></FormField></div>
            <label className="flex items-center gap-2 text-sm font-semibold text-forest-800 sm:col-span-2"><input type="checkbox" className="h-5 w-5 accent-forest-800" checked={edit.customer_visible} onChange={set("customer_visible")} /> Include in a traveller-facing itinerary</label>
          </form>
        )}
      </Modal>
      <ConfirmDialog open={!!del} title="Delete this itinerary item?" tone="clay" confirmLabel="Delete" busy={busy} onCancel={() => setDel(null)} onConfirm={remove}><p>“{del?.title}” will be removed from this departure's plan.</p></ConfirmDialog>
    </div>
  );
}
