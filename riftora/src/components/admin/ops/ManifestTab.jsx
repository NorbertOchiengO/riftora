import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { supabase } from "../../../lib/supabase.js";
import { Btn, EmptyState, Notice, Pills, SearchInput, Spinner, StatusBadge, TableWrap, th, td, useRows } from "../ui.jsx";
import { csvDownload } from "./shared.jsx";

const FILTERS = [["all", "All"], ["confirmed", "Confirmed"], ["pending", "Pending"], ["cancelled", "Cancelled / rejected"]];
const SORTS = { name: (a, b) => a.customer_name.localeCompare(b.customer_name), reference: (a, b) => a.reference.localeCompare(b.reference), guests: (a, b) => b.guests - a.guests, newest: (a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? "") };

export function ManifestTab({ departure, can }) {
  const { rows, error } = useRows(() => supabase.rpc("departure_manifest", { p_departure: departure.id }), [departure.id]);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("name");

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (rows ?? [])
      .filter((r) => filter === "all" || (filter === "cancelled" ? ["cancelled", "rejected"].includes(r.status) : r.status === filter))
      .filter((r) => !term || [r.customer_name, r.reference, r.customer_email, r.customer_phone].some((v) => (v ?? "").toLowerCase().includes(term)))
      .sort(SORTS[sort]);
  }, [rows, q, filter, sort]);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (rows === null) return <Spinner />;
  const confirmedGuests = rows.filter((r) => r.status === "confirmed").reduce((n, r) => n + r.guests, 0);
  const pendingGuests = rows.filter((r) => r.status === "pending").reduce((n, r) => n + r.guests, 0);

  function exportCsv() {
    const head = ["Reference", "Name", "Email", "Phone", "Guests", "Status", "Special requirements"];
    if (can.operations) head.push("Emergency contact", "Emergency phone", "Relationship");
    csvDownload(`manifest-${departure.departure_date}.csv`, [head, ...shown.map((r) => [r.reference, r.customer_name, r.customer_email, r.customer_phone, r.guests, r.status, r.special_requirements, ...(can.operations ? [r.emergency_name, r.emergency_phone, r.emergency_relation] : [])])]);
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-forest-800" data-testid="manifest-count">
        <strong>{rows.length}</strong> booking{rows.length === 1 ? "" : "s"} · <strong>{confirmedGuests}</strong> confirmed traveller{confirmedGuests === 1 ? "" : "s"} · {pendingGuests} awaiting a decision · capacity {departure.capacity}
      </p>
      {!can.operations && <Notice tone="info">Emergency contacts are visible to operations staff only.</Notice>}
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput value={q} onChange={setQ} label="Search the manifest" placeholder="Search name, reference, phone…" className="min-w-0 flex-1" />
        <label className="flex items-center gap-2 text-sm font-semibold text-forest-800">Sort
          <select value={sort} onChange={(e) => setSort(e.target.value)} className="rounded-lg border border-forest-800/25 bg-white px-2 py-1.5 text-sm">
            <option value="name">Name</option><option value="reference">Reference</option><option value="guests">Most guests</option><option value="newest">Newest</option>
          </select>
        </label>
        <Btn tone="quiet" size="sm" onClick={exportCsv} disabled={!shown.length}><Download size={15} aria-hidden="true" /> Export CSV</Btn>
      </div>
      <Pills label="Filter by status" options={FILTERS.map(([value, label]) => ({ value, label }))} value={filter} onChange={setFilter} />
      {shown.length === 0 ? <EmptyState title="No travellers to show">{rows.length ? "Nothing matches those filters." : "No bookings are linked to this departure yet."}</EmptyState> : (
        <TableWrap label="Traveller manifest">
          <thead><tr><th className={th}>Reference</th><th className={th}>Traveller</th><th className={th}>Contact</th><th className={th}>Guests</th><th className={th}>Status</th><th className={th}>Special requirements</th>{can.operations && <th className={th}>Emergency contact</th>}</tr></thead>
          <tbody className="divide-y divide-forest-800/10">
            {shown.map((r) => (
              <tr key={r.booking_id}>
                <td className={`${td} font-mono text-xs`}>{r.reference}</td>
                <td className={td}>{r.customer_name}</td>
                <td className={td}><span className="block break-all">{r.customer_email}</span><span className="block text-xs text-forest-700">{r.customer_phone}</span></td>
                <td className={td}>{r.guests}</td>
                <td className={td}><StatusBadge status={r.status} /></td>
                <td className={td}>{r.special_requirements || <span className="text-forest-600">—</span>}</td>
                {can.operations && <td className={td}>{r.emergency_name ? <>{r.emergency_name}<span className="block text-xs text-forest-700">{r.emergency_phone}{r.emergency_relation ? ` · ${r.emergency_relation}` : ""}</span></> : <span className="text-forest-600">Not provided</span>}</td>}
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
    </div>
  );
}
