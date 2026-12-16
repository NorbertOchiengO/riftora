import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { supabase } from "../../lib/supabase.js";
import { useSearchParams } from "../../lib/router.jsx";
import { EmptyState, Notice, PageHeader, Pagination, SearchInput, Spinner, TableWrap, fmtDate, likeSafe, td, th, useDebounced } from "./ui.jsx";

const SIZE = 20;

export function CustomersPanel() {
  const [params] = useSearchParams();
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ rows: null, error: null });
  const debounced = useDebounced(search);
  useEffect(() => { if (params.get("q") !== null) setSearch(params.get("q") ?? ""); }, [params]);
  useEffect(() => setPage(1), [debounced]);
  useEffect(() => {
    let off = false;
    setState((s) => ({ ...s, error: null }));
    supabase.rpc("customer_list", { p_search: likeSafe(debounced) || null, p_limit: SIZE, p_offset: (page - 1) * SIZE }).then(({ data, error }) => {
      if (!off) setState(error ? { rows: null, error: "Couldn't load customers." } : { rows: data ?? [], error: null });
    });
    return () => { off = true; };
  }, [debounced, page]);
  const { rows, error } = state;
  const total = rows?.[0]?.total_count ?? 0;

  return (
    <section className="space-y-4">
      <PageHeader title="Customers" subtitle="People who have sent a booking request or enquiry, grouped by email. You only see the figures for areas you have access to." />
      <SearchInput className="max-w-md" value={search} onChange={setSearch} placeholder="Name or email" label="Search customers" />
      {error && <Notice tone="error">{error}</Notice>}
      {rows === null && !error && <Spinner />}
      {rows?.length === 0 && <EmptyState icon={Users} title="No customers found">Customers appear here once someone sends a booking request or enquiry.</EmptyState>}
      {rows?.length > 0 && (
        <TableWrap label="Customers">
          <thead><tr><th className={th}>Customer</th><th className={th}>Phone</th><th className={th}>Bookings</th><th className={th}>Enquiries</th><th className={th}>First contact</th><th className={th}>Latest</th></tr></thead>
          <tbody className="divide-y divide-forest-800/10">
            {rows.map((c) => (
              <tr key={c.email}>
                <td className={td + " min-w-[12rem]"}><span className="font-semibold">{c.name}</span><a className="block text-xs underline" href={`mailto:${c.email}`}>{c.email}</a></td>
                <td className={td}>{c.phone ?? "—"}</td>
                <td className={td}>{c.bookings}</td>
                <td className={td}>{c.enquiries}</td>
                <td className={td + " whitespace-nowrap"}>{fmtDate(c.first_seen)}</td>
                <td className={td + " whitespace-nowrap"}>{fmtDate(c.last_seen)}</td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      <Pagination page={page} pageSize={SIZE} total={Number(total)} onPage={setPage} />
    </section>
  );
}
