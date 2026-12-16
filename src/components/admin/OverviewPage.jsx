import { useEffect, useState } from "react";
import { CalendarCheck, CalendarClock, ClipboardList, Compass, Inbox, MessageSquare, Star, UserCheck, Users } from "lucide-react";
import { supabase } from "../../lib/supabase.js";
import { Link } from "../../lib/router.jsx";
import { loadStats } from "../../lib/adminData.js";
import { experiences as builtIn } from "../../data/experiences.js";
import { AreaChart, CHART_COLORS, ColumnChart, Donut, HBars } from "./charts.jsx";
import { Card, CardTitle, EmptyState, Notice, Spinner, StatCard, StatusBadge, TableWrap, ago, fmtDate, td, th, todayISO } from "./ui.jsx";

const STATUS_COLORS = {
  pending: CHART_COLORS.gold, new: CHART_COLORS.gold, confirmed: CHART_COLORS.forest, in_progress: CHART_COLORS.sage,
  replied: CHART_COLORS.sage, completed: CHART_COLORS.sage, converted: CHART_COLORS.forest,
  rejected: CHART_COLORS.clay, cancelled: CHART_COLORS.clay, closed: CHART_COLORS.sand,
};
const slices = (by, order) => order.map((k) => ({ label: k.replace(/_/g, " "), value: by?.[k] ?? 0, color: STATUS_COLORS[k] }));

export function variantFor(can, isOwner) {
  if (isOwner) return "owner";
  if (can.bookings && can.enquiries) return "both";
  if (can.bookings) return "booking";
  if (can.enquiries) return "enquiry";
  return "content";
}

export function OverviewPage({ auth }) {
  const { profile, can, isOwner } = auth;
  const variant = variantFor(can, isOwner);
  const [state, setState] = useState({ stats: null, error: null });
  useEffect(() => {
    let off = false;
    loadStats(6).then((r) => { if (!off) setState({ stats: r.stats ?? null, error: r.error ?? null }); });
    return () => { off = true; };
  }, []);
  const { stats: raw, error } = state;
  // Built-in experiences have no database row until the team edits them, so the
  // database alone under-counts what is live. Fold them in here.
  const [expRows, setExpRows] = useState(null);
  useEffect(() => {
    let off = false;
    Promise.resolve(supabase.from("experiences").select("id, status")).then(({ data }) => { if (!off) setExpRows(data ?? []); });
    return () => { off = true; };
  }, []);
  const stats = raw && expRows ? { ...raw, experiences: { by_status: withBuiltIns(expRows) } } : raw;
  const first = (profile.display_name || "").split(/\s+/)[0];
  const heading = { owner: "Owner overview", booking: "Booking desk", enquiry: "Enquiry desk", both: "Bookings & enquiries desk", content: "Experience content" }[variant];

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-3xl bg-[#0F3D3A] p-6 text-[#F2E6D6] sm:p-8" aria-label="Welcome">
        <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-16 h-56 w-56 rounded-full bg-[#F4B13B]/25 blur-2xl" />
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#F4B13B]">{heading}</p>
        <h1 className="mt-2 text-2xl font-extrabold sm:text-3xl">Welcome back{first ? `, ${first}` : ""}.</h1>
        <p className="mt-2 max-w-xl text-sm text-[#F2E6D6]/85">
          {new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}. {" "}
          {stats ? summaryLine(stats, can) : "Loading your figures…"}
        </p>
      </section>

      {error && <Notice tone="error">{error} Check that the latest database migration has been applied.</Notice>}
      {!stats && !error && <Spinner />}
      {stats && variant === "content" && <ContentView stats={stats} />}
      {stats && variant !== "content" && (
        <>
          <Kpis stats={stats} can={can} isOwner={isOwner} variant={variant} />
          <div className="grid gap-6 lg:grid-cols-3">
            {can.bookings && <Card className="lg:col-span-2"><CardTitle title="Booking requests per month" hint="Requests received, last 6 months" /><ColumnChart data={stats.bookings?.series} series={[{ key: "count", label: "Booking requests", color: CHART_COLORS.forest }]} emptyText="No booking requests in this period yet." /></Card>}
            {can.bookings && <Card><CardTitle title="Booking status" /><Donut items={slices(stats.bookings?.by_status, ["pending", "confirmed", "completed", "rejected", "cancelled"])} centerLabel="requests" emptyText="No booking requests yet." /></Card>}
            {can.enquiries && <Card className="lg:col-span-2"><CardTitle title="Enquiries and conversions" hint="Enquiries received vs. marked converted" /><ColumnChart data={stats.enquiries?.series} series={[{ key: "count", label: "Enquiries", color: CHART_COLORS.gold }, { key: "converted", label: "Converted", color: CHART_COLORS.forest }]} emptyText="No enquiries in this period yet." /></Card>}
            {can.enquiries && <Card><CardTitle title="Enquiry status" /><Donut items={slices(stats.enquiries?.by_status, ["new", "in_progress", "replied", "converted", "closed"])} centerLabel="enquiries" emptyText="No enquiries yet." /></Card>}
            {can.bookings && <Card><CardTitle title="Popular experiences" hint="By booking requests" /><HBars items={(stats.bookings?.popular ?? []).map((p) => ({ label: p.title, value: p.count }))} emptyText="No booking requests yet." /></Card>}
            {stats.customers && isOwner && <Card className="lg:col-span-2"><CardTitle title="New customers per month" hint="First contact via a booking request or enquiry" /><AreaChart data={stats.customers.series} label="New customers" emptyText="No customers yet." /></Card>}
          </div>
          <div className="grid gap-6 lg:grid-cols-3">
            <Tasks stats={stats} can={can} isOwner={isOwner} />
            {isOwner && <Activity items={stats.activity} />}
          </div>
          <div className="grid gap-6 xl:grid-cols-2">
            {can.bookings && <UpcomingDepartures />}
            {can.bookings && <RecentBookings />}
            {can.enquiries && <RecentEnquiries />}
          </div>
          {isOwner && (
            <Card>
              <CardTitle title="Revenue" hint="Payments are not part of the site yet." />
              <EmptyState icon={ClipboardList} title="No payment data">Bookings are requests only; no payment gateway is connected, so no revenue figures are shown.</EmptyState>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

/** Status counts across built-in experiences (no row = live) and dashboard rows. */
function withBuiltIns(rows) {
  const byId = new Map(rows.map((r) => [r.id, r.status]));
  const out = {};
  const add = (st) => { out[st] = (out[st] ?? 0) + 1; };
  for (const b of builtIn) add(byId.get(b.id) ?? "published");
  const ids = new Set(builtIn.map((b) => b.id));
  for (const r of rows) if (!ids.has(r.id)) add(r.status);
  return out;
}

function summaryLine(s, can) {
  const parts = [];
  if (can.bookings) parts.push(`${s.bookings?.by_status?.pending ?? 0} booking request(s) pending`);
  if (can.enquiries) parts.push(`${s.enquiries?.by_status?.new ?? 0} new enquir${(s.enquiries?.by_status?.new ?? 0) === 1 ? "y" : "ies"}`);
  return parts.length ? `${parts.join(" · ")}.` : "Here's the state of your experience content.";
}

function Kpis({ stats, can, isOwner, variant }) {
  const b = stats.bookings, e = stats.enquiries;
  const exp = stats.experiences?.by_status ?? {};
  const tiles = [];
  if (can.bookings) {
    tiles.push(["Total bookings", b?.total, CalendarCheck, "forest", "/admin?tab=bookings"]);
    tiles.push(["Pending", b?.by_status?.pending ?? 0, CalendarClock, "gold", "/admin?tab=bookings&f=pending"]);
    tiles.push(["Confirmed", b?.by_status?.confirmed ?? 0, UserCheck, "forest", "/admin?tab=bookings&f=confirmed"]);
    tiles.push(["Upcoming departures", b?.upcoming_departures, CalendarClock, "sand", "/admin?tab=bookings&f=upcoming", "next 30 days"]);
    if (variant === "booking" || variant === "both") tiles.push(["Follow-ups due", b?.follow_ups_due, ClipboardList, "clay", "/admin?tab=bookings&f=followup"]);
  }
  if (can.enquiries) {
    tiles.push(["New enquiries", e?.by_status?.new ?? 0, Inbox, "gold", "/admin?tab=enquiries&f=new"]);
    tiles.push(["Unassigned", e?.unassigned, MessageSquare, "clay", "/admin?tab=enquiries&f=unassigned"]);
    if (variant !== "owner") tiles.push(["Assigned to me", e?.mine, UserCheck, "forest", "/admin?tab=enquiries&f=mine"]);
    tiles.push(["Follow-ups due", e?.follow_ups_due, ClipboardList, "clay", "/admin?tab=enquiries&f=followup"]);
    if (variant === "enquiry") {
      tiles.push(["Converted", e?.by_status?.converted ?? 0, UserCheck, "forest", "/admin?tab=enquiries&f=converted"]);
      tiles.push(["Closed", e?.by_status?.closed ?? 0, Inbox, "sand", "/admin?tab=enquiries&f=closed"]);
    }
  }
  if (isOwner) {
    tiles.push(["Active experiences", exp.published ?? 0, Compass, "forest", "/admin?tab=experiences&f=published"]);
    tiles.push(["Customers", stats.customers?.total, Users, "sand", "/admin?tab=customers"]);
    tiles.push(["Reviews to moderate", stats.reviews?.pending ?? 0, Star, "gold", "/admin?tab=reviews&f=pending"]);
    tiles.push(["Active team", stats.team, UserCheck, "sand", "/admin?tab=team"]);
  }
  return (
    <section aria-label="Key figures" className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
      {tiles.map(([label, value, icon, tone, to, hint]) => <StatCard key={label} label={label} value={value} icon={icon} tone={tone} to={to} hint={hint} />)}
    </section>
  );
}

function Tasks({ stats, can, isOwner }) {
  const t = [];
  if (can.bookings) {
    t.push([stats.bookings?.by_status?.pending ?? 0, "booking requests to confirm or decline", "/admin?tab=bookings&f=pending"]);
    t.push([stats.bookings?.follow_ups_due ?? 0, "booking follow-ups due", "/admin?tab=bookings&f=followup"]);
  }
  if (can.enquiries) {
    t.push([stats.enquiries?.by_status?.new ?? 0, "new enquiries to answer", "/admin?tab=enquiries&f=new"]);
    t.push([stats.enquiries?.unassigned ?? 0, "enquiries with no owner", "/admin?tab=enquiries&f=unassigned"]);
    t.push([stats.enquiries?.follow_ups_due ?? 0, "enquiry follow-ups due", "/admin?tab=enquiries&f=followup"]);
  }
  if (isOwner) {
    t.push([stats.reviews?.pending ?? 0, "reviews awaiting moderation", "/admin?tab=reviews&f=pending"]);
    t.push([(stats.experiences?.by_status?.review ?? 0), "experiences awaiting review", "/admin?tab=experiences&f=review"]);
  }
  const open = t.filter(([n]) => n > 0);
  return (
    <Card>
      <CardTitle title="Pending tasks" hint="Counted live from your records" />
      {open.length === 0 ? <p className="rounded-xl bg-forest-100 px-4 py-6 text-center text-sm font-semibold text-forest-900">Nothing waiting. Nice work.</p> : (
        <ul className="space-y-2">
          {open.map(([n, text, to]) => (
            <li key={text}>
              <Link to={to} className="flex items-center gap-3 rounded-xl border border-forest-800/10 px-3.5 py-3 text-sm hover:bg-forest-800/5">
                <span className="grid h-8 min-w-8 place-items-center rounded-full bg-gold-400 px-2 text-sm font-extrabold text-[#0F3D3A]">{n}</span>
                <span className="font-medium text-forest-900">{text}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Activity({ items }) {
  return (
    <Card className="lg:col-span-2">
      <CardTitle title="Recent team activity" hint="From the change log (owners only)" />
      {!items?.length ? <p className="py-6 text-center text-sm text-forest-700">No activity recorded yet.</p> : (
        <ol className="relative space-y-4 border-l-2 border-forest-800/15 pl-5">
          {items.map((a) => (
            <li key={a.id} className="relative">
              <span aria-hidden="true" className="absolute -left-[1.6rem] top-1.5 h-3 w-3 rounded-full border-2 border-white bg-gold-400" />
              <p className="text-sm font-semibold text-forest-900">{a.summary}</p>
              <p className="text-xs text-forest-700">{a.actor_name ?? "System"} · {ago(a.created_at)}</p>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

function useRecent(build) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    let off = false;
    Promise.resolve(build()).then(({ data }) => { if (!off) setRows(data ?? []); });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return rows;
}

function MiniTable({ title, to, rows, cols, empty }) {
  return (
    <Card className="min-w-0">
      <CardTitle title={title}><Link to={to} className="text-sm font-bold text-forest-800 underline underline-offset-4">View all</Link></CardTitle>
      {rows === null ? <Spinner /> : rows.length === 0 ? <p className="py-6 text-center text-sm text-forest-700">{empty}</p> : (
        <TableWrap label={title}>
          <thead><tr>{cols.map((c) => <th key={c.h} scope="col" className={th}>{c.h}</th>)}</tr></thead>
          <tbody className="divide-y divide-forest-800/10">{rows.map((r) => <tr key={r.id}>{cols.map((c) => <td key={c.h} className={td}>{c.v(r)}</td>)}</tr>)}</tbody>
        </TableWrap>
      )}
    </Card>
  );
}

function UpcomingDepartures() {
  const rows = useRecent(() => supabase.from("bookings").select("id, reference, customer_name, experience_title, preferred_date, guests").eq("status", "confirmed").gte("preferred_date", todayISO()).order("preferred_date").limit(5));
  return <MiniTable title="Upcoming departures" to="/admin?tab=bookings&f=upcoming" rows={rows} empty="No confirmed departures coming up." cols={[
    { h: "Date", v: (r) => fmtDate(r.preferred_date) }, { h: "Experience", v: (r) => r.experience_title }, { h: "Guest", v: (r) => `${r.customer_name} (${r.guests})` }]} />;
}
function RecentBookings() {
  const rows = useRecent(() => supabase.from("bookings").select("id, reference, customer_name, experience_title, status, created_at").order("created_at", { ascending: false }).limit(5));
  return <MiniTable title="Recent booking requests" to="/admin?tab=bookings" rows={rows} empty="No booking requests yet." cols={[
    { h: "Ref", v: (r) => <span className="font-mono text-xs">{r.reference}</span> }, { h: "Customer", v: (r) => r.customer_name }, { h: "Status", v: (r) => <StatusBadge status={r.status} /> }]} />;
}
function RecentEnquiries() {
  const rows = useRecent(() => supabase.from("enquiries").select("id, name, experience_title, status, created_at").order("created_at", { ascending: false }).limit(5));
  return <MiniTable title="Recent enquiries" to="/admin?tab=enquiries" rows={rows} empty="No enquiries yet." cols={[
    { h: "From", v: (r) => r.name }, { h: "About", v: (r) => r.experience_title ?? "General" }, { h: "Status", v: (r) => <StatusBadge status={r.status} /> }]} />;
}

function ContentView({ stats }) {
  const by = stats.experiences?.by_status ?? {};
  return (
    <>
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Experience content">
        {["draft", "review", "published", "unpublished", "archived"].map((s) => <StatCard key={s} label={s} value={by[s] ?? 0} icon={Compass} tone={s === "published" ? "forest" : "sand"} to={`/admin?tab=experiences&f=${s}`} />)}
      </section>
      <Card><CardTitle title="Your access" /><p className="text-sm text-forest-800">You manage experience content and availability. Booking and enquiry figures are visible only to team members with those permissions.</p></Card>
    </>
  );
}
