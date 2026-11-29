import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { supabase } from "../../../lib/supabase.js";
import { Btn, Card, ConfirmDialog, EmptyState, Notice, Spinner, fmtDate, ago, useRows, useToast } from "../ui.jsx";
import { errText } from "./shared.jsx";

const ROLES = [["leader", "Trip leader"], ["guide", "Guide"], ["support", "Support"]];
const roleLabel = (r) => ROLES.find(([k]) => k === r)?.[1] ?? r;

export function GuidesTab({ departure, can, onChanged }) {
  const toast = useToast();
  const closed = ["completed", "cancelled"].includes(departure.status);
  const { rows, error, reload } = useRows(() => supabase.from("departure_assignments").select("id, role, note, assigned_at, removed_at, guide:guides(id, full_name, kind, phone, email, is_active)").eq("departure_id", departure.id).order("assigned_at", { ascending: false }), [departure.id]);
  const { rows: guides } = useRows(() => supabase.from("guides").select("id, full_name, kind, is_active").eq("is_active", true).order("full_name"));
  const [guideId, setGuideId] = useState("");
  const [role, setRole] = useState("guide");
  const [conflicts, setConflicts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [remove, setRemove] = useState(null);

  useEffect(() => {
    let off = false;
    setConflicts([]);
    if (!guideId) return undefined;
    supabase.rpc("guide_conflicts", { p_guide: guideId, p_from: departure.departure_date, p_to: departure.return_date ?? departure.departure_date, p_exclude: departure.id })
      .then(({ data }) => { if (!off) setConflicts(data ?? []); });
    return () => { off = true; };
  }, [guideId, departure]);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (rows === null) return <Spinner />;
  const active = rows.filter((r) => !r.removed_at);
  const history = rows.filter((r) => r.removed_at);
  const assignedIds = new Set(active.map((r) => r.guide?.id));
  const available = (guides ?? []).filter((g) => !assignedIds.has(g.id));
  const hasLeader = active.some((r) => r.role === "leader");

  async function assign(e) {
    e.preventDefault();
    if (!guideId) return;
    setBusy(true);
    const { error: err } = await supabase.from("departure_assignments").insert({ departure_id: departure.id, guide_id: guideId, role });
    setBusy(false);
    if (err) { toast.error(err.code === "23505" ? "That guide is already assigned, or this departure already has a trip leader." : errText(err)); return; }
    toast.success("Guide assigned."); setGuideId(""); reload(); onChanged?.();
  }
  async function doRemove() {
    setBusy(true);
    const { error: err } = await supabase.from("departure_assignments").update({ removed_at: new Date().toISOString() }).eq("id", remove.id);
    setBusy(false); setRemove(null);
    if (err) { toast.error(errText(err)); return; }
    toast.success("Assignment ended. It stays in the history."); reload(); onChanged?.();
  }

  return (
    <div className="space-y-5">
      {!hasLeader && !closed && <Notice tone="warn">No trip leader is assigned yet.</Notice>}
      {active.length === 0 ? <EmptyState title="No guides assigned">Assign a guide below.</EmptyState> : (
        <ul className="space-y-2">
          {active.map((a) => (
            <li key={a.id}><Card className="flex flex-wrap items-center justify-between gap-3 !p-4">
              <div className="min-w-0">
                <p className="font-bold text-forest-900">{a.guide?.full_name} <span className="ml-1 rounded-full bg-gold-200 px-2 py-0.5 text-xs font-bold text-forest-900">{roleLabel(a.role)}</span></p>
                <p className="text-xs text-forest-700">{a.guide?.kind === "internal" ? "Team member" : "External guide"}{a.guide?.phone ? ` · ${a.guide.phone}` : ""}{a.guide?.email ? ` · ${a.guide.email}` : ""}</p>
              </div>
              {!closed && <Btn tone="quiet" size="sm" onClick={() => setRemove(a)}>Remove</Btn>}
            </Card></li>
          ))}
        </ul>
      )}
      {!closed && (
        <form onSubmit={assign} className="space-y-3 rounded-2xl border border-forest-800/10 bg-white p-4">
          <h3 className="font-bold text-forest-900">Assign a guide</h3>
          <div className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
            <label className="text-sm font-semibold text-forest-800">Guide
              <select value={guideId} onChange={(e) => setGuideId(e.target.value)} className="mt-1 w-full rounded-lg border border-forest-800/25 bg-white px-3 py-2">
                <option value="">Choose…</option>
                {available.map((g) => <option key={g.id} value={g.id}>{g.full_name}{g.kind === "external" ? " (external)" : ""}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold text-forest-800">Role
              <select value={role} onChange={(e) => setRole(e.target.value)} className="mt-1 w-full rounded-lg border border-forest-800/25 bg-white px-3 py-2">
                {ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <Btn type="submit" loading={busy} disabled={!guideId}>Assign</Btn>
          </div>
          {guides && guides.length === 0 && <p className="text-sm text-forest-700">No guides yet. Add them in the Guides tab of Trip Operations.</p>}
          {conflicts.length > 0 && (
            <div role="alert" className="flex gap-2 rounded-xl border border-gold-500/60 bg-gold-100 p-3 text-sm text-forest-900">
              <AlertTriangle size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
              <div><strong>Schedule overlap.</strong> This guide is also assigned to:
                <ul className="mt-1 list-disc pl-5">{conflicts.map((c) => <li key={c.departure_id}>{c.experience_title}{c.name ? ` (${c.name})` : ""}, {fmtDate(c.departure_date)}{c.return_date ? ` to ${fmtDate(c.return_date)}` : ""}</li>)}</ul>
                You can still assign them if that is intended.</div>
            </div>
          )}
        </form>
      )}
      <section aria-label="Assignment history">
        <h3 className="mb-2 font-bold text-forest-900">Assignment history</h3>
        {history.length === 0 ? <p className="text-sm text-forest-700">No past assignments on this departure.</p> : (
          <ul className="divide-y divide-forest-800/10 text-sm">
            {history.map((a) => <li key={a.id} className="flex flex-wrap justify-between gap-2 py-2"><span>{a.guide?.full_name} · {roleLabel(a.role)}</span><span className="text-xs text-forest-700">Assigned {ago(a.assigned_at)} · removed {ago(a.removed_at)}</span></li>)}
          </ul>
        )}
      </section>
      <ConfirmDialog open={!!remove} title="Remove this guide?" confirmLabel="Remove" tone="clay" busy={busy} onCancel={() => setRemove(null)} onConfirm={doRemove}>
        <p>{remove?.guide?.full_name} will be taken off this departure. The assignment stays in the history.</p>
      </ConfirmDialog>
    </div>
  );
}
