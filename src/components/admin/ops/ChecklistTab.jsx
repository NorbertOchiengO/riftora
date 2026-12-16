import { useState } from "react";
import { Plus, ShieldCheck } from "lucide-react";
import { supabase } from "../../../lib/supabase.js";
import { Btn, EmptyState, Notice, Spinner, ago, useRows, useToast } from "../ui.jsx";
import { errText } from "./shared.jsx";

export function ChecklistTab({ departure, onChanged }) {
  const toast = useToast();
  const closed = ["completed", "cancelled"].includes(departure.status);
  const { rows, error, reload } = useRows(() => supabase.from("departure_tasks").select("id, label, grp, is_done, done_by_name, done_at, note, sort_order").eq("departure_id", departure.id).order("grp", { ascending: false }).order("sort_order"), [departure.id]);
  const [busy, setBusy] = useState(null);
  const [label, setLabel] = useState("");
  const [grp, setGrp] = useState("preparation");

  if (error) return <Notice tone="error">{error}</Notice>;
  if (rows === null) return <Spinner />;
  const done = rows.filter((r) => r.is_done).length;

  async function start() {
    setBusy("init");
    const { error: err } = await supabase.rpc("init_departure_checklist", { p_departure: departure.id });
    setBusy(null);
    if (err) { toast.error(errText(err, "Couldn't create the checklist.")); return; }
    reload(); onChanged?.();
  }
  async function toggle(t) {
    setBusy(t.id);
    const { error: err } = await supabase.from("departure_tasks").update({ is_done: !t.is_done }).eq("id", t.id);
    setBusy(null);
    if (err) { toast.error(errText(err)); return; }
    reload(); onChanged?.();
  }
  async function add(e) {
    e.preventDefault();
    if (!label.trim()) return;
    setBusy("add");
    const { error: err } = await supabase.from("departure_tasks").insert({ departure_id: departure.id, label: label.trim(), grp, sort_order: 200 });
    setBusy(null);
    if (err) { toast.error(err.code === "23505" ? "That task is already on the list." : errText(err)); return; }
    setLabel(""); reload(); onChanged?.();
  }

  const groups = [["safety", "Safety reminders"], ["preparation", "Preparation"]];
  return (
    <div className="space-y-4">
      {rows.length === 0 ? (
        <EmptyState title="No checklist yet" action={!closed && <Btn onClick={start} loading={busy === "init"}><Plus size={16} aria-hidden="true" /> Create from template</Btn>}>
          The starter list is built from the checklist template for this activity type. Owners can edit the template.
        </EmptyState>
      ) : (
        <>
          <div>
            <p className="text-sm font-semibold text-forest-900" data-testid="checklist-progress">{done} of {rows.length} done · {rows.length - done} outstanding</p>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-forest-800/10" role="progressbar" aria-valuemin={0} aria-valuemax={rows.length} aria-valuenow={done} aria-label="Checklist progress"><div className="h-full bg-forest-800" style={{ width: `${rows.length ? (done / rows.length) * 100 : 0}%` }} /></div>
          </div>
          {groups.map(([g, title]) => {
            const items = rows.filter((r) => r.grp === g);
            if (!items.length) return null;
            return (
              <section key={g} aria-label={title} className="rounded-2xl border border-forest-800/10 bg-white p-4">
                <h3 className="flex items-center gap-2 font-bold text-forest-900">{g === "safety" && <ShieldCheck size={18} aria-hidden="true" />}{title}</h3>
                {g === "safety" && <p className="mt-1 text-xs text-forest-700">These are reminders to prompt your own checks. They do not replace your qualified safety procedures, training or insurance requirements.</p>}
                <ul className="mt-2 divide-y divide-forest-800/10">
                  {items.map((t) => (
                    <li key={t.id} className="py-2">
                      <label className="flex items-start gap-3 text-sm">
                        <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-forest-800" checked={t.is_done} disabled={closed || busy === t.id} onChange={() => toggle(t)} />
                        <span className="min-w-0"><span className={t.is_done ? "text-forest-700 line-through" : "font-medium text-forest-900"}>{t.label}</span>
                          {t.is_done && <span className="block text-xs text-forest-700">Done by {t.done_by_name ?? "a team member"} · {ago(t.done_at)}</span>}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </>
      )}
      {!closed && rows.length > 0 && (
        <form onSubmit={add} className="flex flex-wrap items-end gap-3 rounded-2xl border border-forest-800/10 bg-white p-4">
          <label className="min-w-0 flex-1 text-sm font-semibold text-forest-800">Add a task
            <input value={label} maxLength={200} onChange={(e) => setLabel(e.target.value)} className="mt-1 w-full rounded-lg border border-forest-800/25 px-3 py-2" />
          </label>
          <label className="text-sm font-semibold text-forest-800">Type
            <select value={grp} onChange={(e) => setGrp(e.target.value)} className="mt-1 rounded-lg border border-forest-800/25 bg-white px-3 py-2"><option value="preparation">Preparation</option><option value="safety">Safety</option></select>
          </label>
          <Btn type="submit" loading={busy === "add"} disabled={!label.trim()}>Add</Btn>
        </form>
      )}
    </div>
  );
}
