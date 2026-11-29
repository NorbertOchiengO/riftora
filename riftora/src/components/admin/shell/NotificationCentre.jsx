import { useCallback, useEffect, useState } from "react";
import { Bell, CheckCheck } from "lucide-react";
import { supabase } from "../../../lib/supabase.js";
import { useSearchParams } from "../../../lib/router.jsx";
import { Spinner, ago, usePopover } from "../ui.jsx";

/**
 * Persistent notifications (the `notifications` table; each person only ever sees their own rows).
 * Rows are created by database triggers, never by this component. The "needs attention" block below
 * is the older live-count summary, kept alongside.
 */
export function NotificationCentre({ items: live = [], can }) {
  const { open, toggle, setOpen, ref } = usePopover();
  const [, setParams] = useSearchParams();
  const [rows, setRows] = useState(null);
  const [unread, setUnread] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    const [list, count] = await Promise.all([
      supabase.from("notifications").select("id, kind, title, body, link, read_at, created_at").order("created_at", { ascending: false }).limit(40),
      supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
    ]);
    if (list.error) { setError(true); return; }
    setError(false); setRows(list.data ?? []); setUnread(count.count ?? (list.data ?? []).filter((n) => !n.read_at).length);
  }, []);

  useEffect(() => {
    let off = false;
    (async () => {
      // Operations reminders (approaching departures, unfinished preparation) are generated on demand; the database de-duplicates them.
      if (can?.operations) await supabase.rpc("generate_ops_reminders");
      if (!off) load();
    })();
    const t = setInterval(load, 60000);
    return () => { off = true; clearInterval(t); };
  }, [load, can?.operations]);

  async function markRead(ids) {
    if (!ids.length) return;
    const now = new Date().toISOString();
    setRows((r) => r?.map((n) => (ids.includes(n.id) ? { ...n, read_at: n.read_at ?? now } : n)));
    setUnread((u) => Math.max(0, u - ids.length));
    const { error: err } = await supabase.from("notifications").update({ read_at: now }).in("id", ids);
    if (err) load();
  }
  function go(n) {
    markRead(n.read_at ? [] : [n.id]);
    setOpen(false);
    if (n.link) {
      const sp = new URLSearchParams(n.link);
      const next = { tab: null, q: null, f: null, edit: null, d: null, v: null, dt: null };
      sp.forEach((v, k) => { next[k] = v; });
      setParams(next);
    }
  }
  const shown = (rows ?? []).filter((n) => showAll || !n.read_at);
  const total = unread + live.length;
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={toggle} aria-haspopup="true" aria-expanded={open} aria-label={`Notifications${total ? `, ${total} item${total === 1 ? "" : "s"}` : ""}`} className="relative rounded-full p-2.5 text-forest-800 hover:bg-forest-800/10">
        <Bell size={20} aria-hidden="true" />
        {total > 0 && <span aria-hidden="true" className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-clay-600 px-1 text-[10px] font-bold text-white">{total > 99 ? "99+" : total}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-40 mt-2 max-h-[80vh] w-[min(92vw,24rem)] overflow-y-auto rounded-2xl border border-forest-800/10 bg-white p-2 shadow-xl">
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <p className="text-xs font-bold uppercase tracking-wider text-forest-700">Notifications</p>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setShowAll((s) => !s)} aria-pressed={showAll} className="text-xs font-semibold text-forest-800 underline">{showAll ? "Unread only" : "Show history"}</button>
              {unread > 0 && <button type="button" onClick={() => markRead((rows ?? []).filter((n) => !n.read_at).map((n) => n.id))} className="inline-flex items-center gap-1 text-xs font-semibold text-forest-800 underline"><CheckCheck size={13} aria-hidden="true" /> Mark all read</button>}
            </div>
          </div>
          {error && <p className="px-3 pb-3 text-sm text-clay-700">Couldn't load notifications.</p>}
          {rows === null && !error && <Spinner />}
          {rows && shown.length === 0 && <p className="px-3 pb-3 text-sm text-forest-700">{showAll ? "No notifications yet." : "You're all caught up."}</p>}
          <ul>
            {shown.map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => go(n)} className={`block w-full rounded-xl px-3 py-2.5 text-left hover:bg-forest-800/5 ${n.read_at ? "opacity-70" : ""}`}>
                  <span className="flex items-start gap-2">
                    {!n.read_at && <span aria-label="Unread" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-clay-600" />}
                    <span className="min-w-0"><span className="block text-sm font-semibold text-forest-900">{n.title}</span>
                      {n.body && <span className="block truncate text-xs text-forest-700">{n.body}</span>}
                      <span className="block text-xs text-forest-600">{ago(n.created_at)}</span></span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {live.length > 0 && (
            <div className="mt-1 border-t border-forest-800/10 pt-1">
              <p className="px-3 py-2 text-xs font-bold uppercase tracking-wider text-forest-700">Needs attention</p>
              {live.map((n) => (
                <button key={n.key} type="button" onClick={() => { setOpen(false); setParams({ tab: n.tab, f: n.f, q: null, edit: null }); }} className="block w-full rounded-xl px-3 py-2 text-left text-sm font-medium text-forest-900 hover:bg-forest-800/5">{n.text}</button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
