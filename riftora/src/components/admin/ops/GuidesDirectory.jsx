import { useState } from "react";
import { Plus } from "lucide-react";
import { supabase } from "../../../lib/supabase.js";
import { Btn, Card, EmptyState, FormField, Modal, Notice, Spinner, fmtDate, inputCls, useRows, useToast } from "../ui.jsx";
import { errText } from "./shared.jsx";

const blank = { kind: "external", full_name: "", phone: "", email: "", certifications: "", notes: "", is_active: true };

/** Guide profiles. External guides are only records: they never get dashboard access. Owners manage; operations staff read. */
export function GuidesDirectory({ isOwner }) {
  const toast = useToast();
  const { rows, error, reload } = useRows(() => supabase.from("guides").select("id, kind, full_name, phone, email, certifications, notes, is_active").order("full_name"));
  const [openId, setOpenId] = useState(null);
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  const [errs, setErrs] = useState({});

  if (error) return <Notice tone="error">{error}</Notice>;
  if (rows === null) return <Spinner />;
  const set = (k) => (e) => setEdit((s) => ({ ...s, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  async function save(e) {
    e.preventDefault();
    const fe = {};
    if (!edit.full_name.trim()) fe.full_name = "Enter the guide's name.";
    if (edit.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(edit.email.trim())) fe.email = "Enter a valid email address.";
    setErrs(fe);
    if (Object.keys(fe).length) return;
    const row = { full_name: edit.full_name.trim(), phone: edit.phone.trim() || null, email: edit.email.trim() || null, certifications: edit.certifications.trim() || null, notes: edit.notes.trim() || null, is_active: !!edit.is_active };
    setBusy(true);
    const { error: err } = edit.id ? await supabase.from("guides").update(row).eq("id", edit.id) : await supabase.from("guides").insert({ ...row, kind: "external" });
    setBusy(false);
    if (err) { toast.error(errText(err)); return; }
    toast.success("Guide saved."); setEdit(null); reload();
  }

  return (
    <div className="space-y-4">
      <Notice tone="info">Guides listed here are records only. Adding an external guide does not give them dashboard access.{!isOwner && " Only owners can add or edit guides."}</Notice>
      {isOwner && <Btn onClick={() => { setErrs({}); setEdit({ ...blank }); }}><Plus size={16} aria-hidden="true" /> Add guide</Btn>}
      {rows.length === 0 ? <EmptyState title="No guides yet">Add the guides and trip leaders you work with.</EmptyState> : (
        <ul className="grid gap-3 md:grid-cols-2">
          {rows.map((g) => (
            <li key={g.id}><Card>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><p className="font-bold text-forest-900">{g.full_name}{!g.is_active && <span className="ml-2 text-xs font-semibold text-clay-700">Inactive</span>}</p>
                  <p className="text-xs text-forest-700">{g.kind === "internal" ? "Team member" : "External guide"}</p></div>
                <div className="flex gap-1"><Btn tone="ghost" size="sm" onClick={() => setOpenId(openId === g.id ? null : g.id)} aria-expanded={openId === g.id}>{openId === g.id ? "Hide" : "Details"}</Btn>
                  {isOwner && <Btn tone="quiet" size="sm" onClick={() => { setErrs({}); setEdit({ ...blank, ...Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v ?? ""])) }); }}>Edit</Btn>}</div>
              </div>
              {openId === g.id && <GuideHistory guide={g} />}
            </Card></li>
          ))}
        </ul>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "Edit guide" : "Add guide"} footer={<><Btn tone="quiet" onClick={() => setEdit(null)}>Cancel</Btn><Btn form="guide-form" type="submit" loading={busy}>Save</Btn></>}>
        {edit && (
          <form id="guide-form" onSubmit={save} noValidate className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><FormField id="g-name" label="Full name" error={errs.full_name} required><input id="g-name" maxLength={120} value={edit.full_name} onChange={set("full_name")} className={inputCls(errs.full_name)} /></FormField></div>
            <FormField id="g-phone" label="Phone"><input id="g-phone" maxLength={30} value={edit.phone} onChange={set("phone")} className={inputCls()} /></FormField>
            <FormField id="g-email" label="Email" error={errs.email}><input id="g-email" type="email" value={edit.email} onChange={set("email")} className={inputCls(errs.email)} /></FormField>
            <div className="sm:col-span-2"><FormField id="g-cert" label="Certifications"><input id="g-cert" maxLength={500} value={edit.certifications} onChange={set("certifications")} className={inputCls()} /></FormField></div>
            <div className="sm:col-span-2"><FormField id="g-notes" label="Notes (staff only)"><textarea id="g-notes" rows={3} maxLength={2000} value={edit.notes} onChange={set("notes")} className={inputCls()} /></FormField></div>
            <label className="flex items-center gap-2 text-sm font-semibold text-forest-800 sm:col-span-2"><input type="checkbox" className="h-5 w-5 accent-forest-800" checked={!!edit.is_active} onChange={set("is_active")} /> Available for assignment</label>
          </form>
        )}
      </Modal>
    </div>
  );
}

function GuideHistory({ guide }) {
  const { rows } = useRows(() => supabase.from("departure_assignments").select("id, role, assigned_at, removed_at, departure:trip_departures(experience_title, name, departure_date, status)").eq("guide_id", guide.id).order("assigned_at", { ascending: false }).limit(20), [guide.id]);
  return (
    <div className="mt-3 space-y-2 border-t border-forest-800/10 pt-3 text-sm">
      {guide.phone && <p><span className="font-semibold">Phone:</span> {guide.phone}</p>}
      {guide.email && <p className="break-all"><span className="font-semibold">Email:</span> {guide.email}</p>}
      {guide.certifications && <p><span className="font-semibold">Certifications:</span> {guide.certifications}</p>}
      {guide.notes && <p><span className="font-semibold">Notes:</span> {guide.notes}</p>}
      <p className="font-semibold">Assignments</p>
      {rows === null ? <Spinner /> : rows.length === 0 ? <p className="text-forest-700">No assignments yet.</p> : (
        <ul className="space-y-1">{rows.map((a) => <li key={a.id} className="text-forest-800">{a.departure?.experience_title}{a.departure?.name ? ` (${a.departure.name})` : ""} · {fmtDate(a.departure?.departure_date)} · {a.role}{a.removed_at ? " · removed" : ""}</li>)}</ul>
      )}
    </div>
  );
}
