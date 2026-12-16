import { useEffect, useState } from "react";
import { loadStats } from "../../lib/adminData.js";
import { useAuth } from "../../lib/auth.jsx";
import { AreaChart, CHART_COLORS, ColumnChart, Donut, HBars } from "./charts.jsx";
import { Card, CardTitle, Notice, PageHeader, Pills, Spinner } from "./ui.jsx";

const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : "—");

export function ReportsPanel() {
  const { can } = useAuth();
  const [months, setMonths] = useState(6);
  const [state, setState] = useState({ stats: null, error: null });
  useEffect(() => {
    let off = false;
    setState((s) => ({ ...s, error: null }));
    loadStats(months).then((r) => { if (!off) setState({ stats: r.stats ?? null, error: r.error ?? null }); });
    return () => { off = true; };
  }, [months]);
  const { stats, error } = state;
  const b = stats?.bookings, e = stats?.enquiries;
  const conv = e ? e.by_status?.converted ?? 0 : 0;

  return (
    <section className="space-y-6">
      <PageHeader title="Reports & analytics" subtitle="Live counts from your own records. Payments aren't part of the site, so there are no revenue figures.">
        <Pills label="Period" value={months} onChange={setMonths} options={[{ value: 6, label: "6 months" }, { value: 12, label: "12 months" }]} />
      </PageHeader>
      {error && <Notice tone="error">{error}</Notice>}
      {!stats && !error && <Spinner />}
      {stats && (
        <div className="grid gap-6 lg:grid-cols-2">
          {can.bookings && <Card><CardTitle title="Booking requests per month" /><ColumnChart data={b?.series} series={[{ key: "count", label: "Booking requests", color: CHART_COLORS.forest }]} emptyText="No booking requests in this period." /></Card>}
          {can.bookings && <Card><CardTitle title="Booking outcomes" hint={b ? `${b.total} request${b.total === 1 ? "" : "s"} in total` : ""} /><Donut items={["pending", "confirmed", "completed", "rejected", "cancelled"].map((k, i) => ({ label: k, value: b?.by_status?.[k] ?? 0, color: [CHART_COLORS.gold, CHART_COLORS.forest, CHART_COLORS.sage, CHART_COLORS.clay, CHART_COLORS.sand][i] }))} centerLabel="requests" emptyText="No booking requests yet." /></Card>}
          {can.enquiries && <Card><CardTitle title="Enquiry conversion" hint={e ? `${pct(conv, e.total)} of ${e.total} enquiries marked converted` : ""} /><ColumnChart data={e?.series} series={[{ key: "count", label: "Enquiries", color: CHART_COLORS.gold }, { key: "converted", label: "Converted", color: CHART_COLORS.forest }]} emptyText="No enquiries in this period." /></Card>}
          {can.enquiries && <Card><CardTitle title="Enquiry status" /><Donut items={["new", "in_progress", "replied", "converted", "closed"].map((k, i) => ({ label: k.replace("_", " "), value: e?.by_status?.[k] ?? 0, color: [CHART_COLORS.gold, CHART_COLORS.sage, CHART_COLORS.sand, CHART_COLORS.forest, CHART_COLORS.clay][i] }))} centerLabel="enquiries" emptyText="No enquiries yet." /></Card>}
          {can.bookings && <Card><CardTitle title="Most requested experiences" hint="Booking requests" /><HBars items={(b?.popular ?? []).map((p) => ({ label: p.title, value: p.count }))} emptyText="No booking requests yet." /></Card>}
          {can.enquiries && <Card><CardTitle title="Most enquired experiences" /><HBars color={CHART_COLORS.gold} items={(e?.popular ?? []).map((p) => ({ label: p.title, value: p.count }))} emptyText="No experience-specific enquiries yet." /></Card>}
          {stats.customers && <Card className="lg:col-span-2"><CardTitle title="Customer growth" hint={`${stats.customers.total} customers in total`} /><AreaChart data={stats.customers.series} label="New customers" emptyText="No customers yet." /></Card>}
        </div>
      )}
    </section>
  );
}
