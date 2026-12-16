import { useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, CheckCircle2, ClipboardList, PlayCircle, Plus, Users, UserX } from "lucide-react";
import { supabase } from "../../lib/supabase.js";
import { useAuth } from "../../lib/auth.jsx";
import { useSearchParams } from "../../lib/router.jsx";
import { Btn, EmptyState, Notice, PageHeader, Pills, Spinner, StatCard, StatusBadge, TableWrap, fmtDate, th, td, todayISO, useRows } from "./ui.jsx";
import { STATUS_LABEL } from "../../lib/opsApi.js";
import { DepartureForm } from "./ops/DepartureForm.jsx";
import { DepartureDetail } from "./ops/DepartureDetail.jsx";
import { GuidesDirectory } from "./ops/GuidesDirectory.jsx";
import { dateRange, fmtTime } from "./ops/shared.jsx";

const VIEWS = [["overview", "Overview"], ["departures", "Departures"], ["guides", "Guides"]];
const ACTIVE = ["planning", "open", "fully_booked", "confirmed", "preparation", "in_progress"];
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + n); return d.toLocaleDateString("en-CA"); };

export function OperationsPanel() {
  const { can, isOwner } = useAuth();
  const [params, setParams] = useSearchParams();
  const view = VIEWS.some(([k]) => k === params.get("v")) ? params.get("v") : "overview";
  const depId = params.get("d");
  const [creating, setCreating] = useState(false);
  const { rows, error, reload } = useRows(() => supabase.rpc("departures_overview", { p_from: addDays(todayISO(), -60), p_to: null, p_statuses: null, p_experience: null }));

  if (depId) return <DepartureDetail id={depId} can={can} onBack={() => setParams({ d: null, dt: null })} onChanged={reload} />;
  return (
    <section className="space-y-5">
      <PageHeader title="Trip operations" subtitle="Scheduled departures, travellers, guides and preparation.">
        {can.operations && <Btn onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" /> New departure</Btn>}
      </PageHeader>
      <Pills label="Operations views" options={VIEWS.filter(([k]) => k !== "guides" || can.operations).map(([value, label]) => ({ value, label }))} value={view} onChange={(v) => setParams({ v })} />
      {error && <Notice tone="error">{error}</Notice>}
      {view === "guides" ? <GuidesDirectory isOwner={isOwner} /> : rows === null && !error ? <Spinner /> : rows && (view === "overview" ? <Overview rows={rows} can={can} open={(id) => setParams({ d: id })} /> : <DepartureList rows={rows} open={(id) => setParams({ d: id })} />)}
      <DepartureForm open={creating} onClose={() => setCreating(false)} onSaved={reload} />
    </section>
  );
}

function Overview({ rows, can, open }) {
  const today = todayISO();
  const m = useMemo(() => {
    const live = rows.filter((r) => ACTIVE.includes(r.status));
    const upcoming = live.filter((r) => r.departure_date >= today && r.status !== "in_progress");
    const soon = upcoming.filter((r) => r.departure_date <= addDays(today, 30));
    const prepNeeded = upcoming.filter((r) => ["confirmed", "preparation"].includes(r.status) && r.departure_date <= addDays(today, 21) && (r.tasks_total === 0 || r.tasks_done < r.tasks_total));
    return {
      upcoming, soon, prepNeeded,
      full: live.filter((r) => r.status === "fully_booked"),
      remaining: upcoming.filter((r) => r.status === "open").reduce((n, r) => n + Math.max(0, r.capacity - r.confirmed_guests), 0),
      inProgress: rows.filter((r) => r.status === "in_progress"),
      recent: rows.filter((r) => r.status === "completed" && (r.return_date ?? r.departure_date) >= addDays(today, -30)),
      unassigned: soon.filter((r) => !r.leader_name),
      outstanding: upcoming.reduce((n, r) => n + Math.max(0, r.tasks_total - r.tasks_done), 0),
    };
  }, [rows, today]);
  const Row = ({ r, note }) => (
    <li><button type="button" onClick={() => open(r.id)} className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left hover:bg-forest-800/5">
      <span className="min-w-0"><span className="block truncate text-sm font-semibold text-forest-900">{r.experience_title}{r.name ? ` · ${r.name}` : ""}</span><span className="block text-xs text-forest-700">{fmtDate(r.departure_date)}{note ? ` · ${note}` : ""}</span></span>
      <StatusBadge status={r.status} />
    </button></li>
  );
  const Block = ({ title, items, note, empty }) => (
    <section aria-label={title} className="rounded-2xl border border-forest-800/10 bg-white p-4">
      <h3 className="mb-1 font-bold text-forest-900">{title}</h3>
      {items.length === 0 ? <p className="px-3 py-2 text-sm text-forest-700">{empty}</p> : <ul>{items.slice(0, 6).map((r) => <Row key={r.id} r={r} note={note?.(r)} />)}</ul>}
    </section>
  );
  if (rows.length === 0) return <EmptyState icon={CalendarClock} title="No departures yet">{can.operations ? "Create the first departure to start planning a trip." : "Departures will appear here once operations staff create them."}</EmptyState>;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Upcoming departures" value={m.upcoming.length} icon={CalendarClock} />
        <StatCard label="Places still open" value={m.remaining} icon={Users} hint="On departures open for bookings" />
        <StatCard label="Fully booked" value={m.full.length} icon={CheckCircle2} />
        <StatCard label="In progress" value={m.inProgress.length} icon={PlayCircle} />
        {can.operations && <StatCard label="Need preparation" value={m.prepNeeded.length} icon={AlertTriangle} tone="clay" hint="Within 21 days, checklist incomplete" />}
        {can.operations && <StatCard label="No trip leader (30 days)" value={m.unassigned.length} icon={UserX} tone="clay" />}
        {can.operations && <StatCard label="Outstanding tasks" value={m.outstanding} icon={ClipboardList} />}
        <StatCard label="Completed (30 days)" value={m.recent.length} icon={CheckCircle2} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Block title="Next departures" items={m.upcoming.sort((a, b) => a.departure_date.localeCompare(b.departure_date))} note={(r) => `${r.confirmed_guests}/${r.capacity} confirmed`} empty="Nothing scheduled." />
        {can.operations && <Block title="Needing preparation" items={m.prepNeeded} note={(r) => `${r.tasks_total - r.tasks_done} tasks outstanding${r.tasks_total === 0 ? " (no checklist yet)" : ""}`} empty="Everything close to departure is prepared." />}
        {can.operations && <Block title="Without a trip leader" items={m.unassigned} empty="Every departure in the next 30 days has a leader." />}
        <Block title="In progress" items={m.inProgress} empty="No departures are running." />
        <Block title="Recently completed" items={m.recent} empty="Nothing completed in the last 30 days." />
      </div>
    </div>
  );
}

function DepartureList({ rows, open }) {
  const [filter, setFilter] = useState("active");
  const shown = rows.filter((r) => (filter === "active" ? ACTIVE.includes(r.status) : filter === "all" ? true : r.status === filter)).sort((a, b) => a.departure_date.localeCompare(b.departure_date));
  const counts = (k) => rows.filter((r) => (k === "active" ? ACTIVE.includes(r.status) : r.status === k)).length;
  return (
    <div className="space-y-4">
      <Pills label="Filter departures" value={filter} onChange={setFilter} options={[{ value: "active", label: "Active", count: counts("active") }, { value: "completed", label: "Completed", count: counts("completed") }, { value: "cancelled", label: "Cancelled", count: counts("cancelled") }, { value: "all", label: "All" }]} />
      {shown.length === 0 ? <EmptyState title="No departures here">Try another filter.</EmptyState> : (
        <TableWrap label="Departures">
          <thead><tr><th className={th}>Departure</th><th className={th}>Dates</th><th className={th}>Places</th><th className={th}>Leader</th><th className={th}>Checklist</th><th className={th}>Status</th></tr></thead>
          <tbody className="divide-y divide-forest-800/10">
            {shown.map((r) => (
              <tr key={r.id}>
                <td className={td}><button type="button" onClick={() => open(r.id)} className="text-left font-bold text-forest-900 underline-offset-2 hover:underline">{r.experience_title}{r.name ? ` · ${r.name}` : ""}</button>{r.meeting_time && <span className="block text-xs text-forest-700">Meet {fmtTime(r.meeting_time)}</span>}</td>
                <td className={td}>{dateRange(fmtDate(r.departure_date), r.return_date ? fmtDate(r.return_date) : null)}</td>
                <td className={td}>{r.confirmed_guests}/{r.capacity}{r.pending_guests ? <span className="block text-xs text-forest-700">+{r.pending_guests} pending</span> : null}</td>
                <td className={td}>{r.leader_name ?? <span className="text-forest-600">—</span>}</td>
                <td className={td}>{r.tasks_total ? `${r.tasks_done}/${r.tasks_total}` : <span className="text-forest-600">—</span>}</td>
                <td className={td}><StatusBadge status={r.status} /></td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      <p className="text-xs text-forest-700">Shows departures from the last 60 days onwards. {Object.values(STATUS_LABEL).length} statuses: {Object.values(STATUS_LABEL).join(", ")}.</p>
    </div>
  );
}
