import { useEffect, useRef, useState } from "react";
import {
  BarChart3, CalendarCheck, CalendarDays, ChevronsLeft, ChevronsRight, Compass, ExternalLink,
  LayoutDashboard, LogOut, Map, ShoppingBag, Menu, MessageSquare, Moon, Search, Settings, ShieldCheck, Star, Sun, User, Users, X,
} from "lucide-react";
import { Link, useSearchParams } from "../../../lib/router.jsx";
import { Logo } from "../../Logo.jsx";
import { globalSearch } from "../../../lib/adminData.js";
import { useDebounced, usePopover, Spinner } from "../ui.jsx";
import { NotificationCentre } from "./NotificationCentre.jsx";

export const NAV = [
  { id: "overview", label: "Overview", icon: LayoutDashboard, perm: "any" },
  { id: "bookings", label: "Bookings", icon: CalendarCheck, perm: "bookings" },
  { id: "enquiries", label: "Enquiries", icon: MessageSquare, perm: "enquiries" },
  { id: "operations", label: "Trip Operations", icon: Map, perm: "operations" },
  { id: "experiences", label: "Experiences", icon: Compass, perm: "experiences" },
  { id: "shop", label: "Shop", icon: ShoppingBag, perm: "shop" },
  { id: "availability", label: "Availability", icon: CalendarDays, perm: "availability" },
  { id: "customers", label: "Customers", icon: Users, perm: "customers" },
  { id: "reviews", label: "Reviews & Testimonials", icon: Star, perm: "reviews" },
  { id: "reports", label: "Reports & Analytics", icon: BarChart3, perm: "reports" },
  { id: "team", label: "Team Management", icon: ShieldCheck, perm: "staff" },
  { id: "settings", label: "Settings", icon: Settings, perm: "any" },
];

/** Which nav items a person may see. The database still decides what they can read or change. */
export function allowedNav(can) {
  const ok = {
    any: true,
    bookings: can.bookings,
    enquiries: can.enquiries,
    experiences: can.experiences,
    shop: can.shop,
    operations: can.operations || can.bookings,
    availability: can.experiences || can.bookings,
    customers: can.bookings || can.enquiries,
    reviews: can.reviews,
    reports: can.bookings || can.enquiries,
    staff: can.staff,
  };
  return NAV.filter((n) => ok[n.perm]);
}

const SIDEBAR_BG = "bg-[#0F3D3A]";

function SidebarBody({ items, current, collapsed, onPick }) {
  return (
    <>
      <div className={`flex h-16 shrink-0 items-center border-b border-white/10 ${collapsed ? "justify-center px-2" : "px-5"}`}>
        <Link to="/admin" onClick={onPick} aria-label="RIFTORA dashboard home" className="flex items-center gap-2 rounded-lg bg-[#F2E6D6] px-2.5 py-1">
          <Logo className={collapsed ? "h-7" : "h-8"} alt="RIFTORA" />
        </Link>
      </div>
      <nav aria-label="Dashboard sections" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {items.map((n) => {
          const active = current === n.id;
          return (
            <Link
              key={n.id}
              to={n.id === "overview" ? "/admin" : `/admin?tab=${n.id}`}
              onClick={onPick}
              aria-current={active ? "page" : undefined}
              title={collapsed ? n.label : undefined}
              className={`group flex items-center gap-3 rounded-xl py-2.5 text-sm font-semibold transition-colors ${collapsed ? "justify-center px-2" : "px-3.5"} ${active ? "bg-[#F4B13B] text-[#0F3D3A]" : "text-[#F2E6D6]/85 hover:bg-white/10 hover:text-white"}`}
            >
              <n.icon size={19} aria-hidden="true" className="shrink-0" />
              <span className={collapsed ? "sr-only" : "truncate"}>{n.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className={`border-t border-white/10 p-3 ${collapsed ? "text-center" : ""}`}>
        <Link to="/" title="View public site" className={`flex items-center gap-3 rounded-xl py-2.5 text-sm font-semibold text-[#F2E6D6]/85 hover:bg-white/10 hover:text-white ${collapsed ? "justify-center px-2" : "px-3.5"}`}>
          <ExternalLink size={18} aria-hidden="true" className="shrink-0" />
          <span className={collapsed ? "sr-only" : ""}>View public site</span>
        </Link>
      </div>
    </>
  );
}

function SearchBox({ can }) {
  const [, setParams] = useSearchParams();
  const [term, setTerm] = useState("");
  const [hits, setHits] = useState(null);
  const [busy, setBusy] = useState(false);
  const { open, setOpen, ref } = usePopover();
  const debounced = useDebounced(term, 300);

  useEffect(() => {
    let cancelled = false;
    if (debounced.trim().length < 2) { setHits(null); return; }
    setBusy(true);
    globalSearch(debounced, can).then((r) => { if (!cancelled) { setHits(r); setBusy(false); } });
    return () => { cancelled = true; };
  }, [debounced, can]);

  function pick(h) {
    setOpen(false);
    setTerm("");
    setParams({ tab: h.tab, q: h.q, f: null, edit: null });
  }

  const show = open && term.trim().length >= 2;
  return (
    <div ref={ref} className="relative min-w-0 flex-1 sm:max-w-md">
      <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-forest-500" />
      <input
        type="search"
        role="combobox"
        aria-expanded={show}
        aria-controls="global-search-list"
        aria-label="Search customers, bookings, enquiries and experiences"
        placeholder="Search customers, bookings, enquiries…"
        value={term}
        onChange={(e) => { setTerm(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        className="w-full rounded-full border border-forest-800/15 bg-sand-100 py-2.5 pl-10 pr-4 text-sm text-forest-900 placeholder:text-forest-500 focus:outline-none focus:ring-2 focus:ring-gold-500/70"
      />
      {show && (
        <div id="global-search-list" className="absolute left-0 right-0 top-full z-40 mt-2 max-h-96 overflow-y-auto rounded-2xl border border-forest-800/10 bg-white p-2 shadow-xl">
          {busy && <Spinner label="Searching…" />}
          {!busy && hits?.length === 0 && <p className="px-3 py-4 text-sm text-forest-700">No matches for “{term.trim()}”.</p>}
          {!busy && hits?.map((h) => (
            <button key={h.key} type="button" onClick={() => pick(h)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-forest-800/5">
              <span className="w-20 shrink-0 text-xs font-bold uppercase tracking-wide text-forest-600">{h.type}</span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-forest-900">{h.title}</span>
                <span className="block truncate text-xs text-forest-700">{h.sub}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function UserMenu({ profile, onSignOut }) {
  const { open, toggle, setOpen, ref } = usePopover();
  const name = profile.display_name || "Team member";
  const initials = name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "R";
  const [, setParams] = useSearchParams();
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={toggle} aria-haspopup="true" aria-expanded={open} aria-label={`Account menu for ${name}`} className="flex items-center gap-2 rounded-full p-1 hover:bg-forest-800/10">
        <span aria-hidden="true" className="grid h-9 w-9 place-items-center rounded-full bg-[#0F3D3A] text-sm font-bold text-[#F4B13B]">{initials}</span>
      </button>
      {open && (
        <div className="absolute right-0 top-full z-40 mt-2 w-60 rounded-2xl border border-forest-800/10 bg-white p-2 shadow-xl">
          <div className="border-b border-forest-800/10 px-3 pb-3 pt-2">
            <p className="truncate text-sm font-bold text-forest-900">{name}</p>
            <p className="text-xs capitalize text-forest-700">{profile.role}</p>
          </div>
          <button type="button" onClick={() => { setOpen(false); setParams({ tab: "settings", q: null, f: null, edit: null }); }} className="mt-1 flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium text-forest-900 hover:bg-forest-800/5">
            <User size={16} aria-hidden="true" /> My profile
          </button>
          <button type="button" onClick={onSignOut} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium text-clay-700 hover:bg-clay-100">
            <LogOut size={16} aria-hidden="true" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

const read = (k, d) => { try { return window.localStorage.getItem(k) ?? d; } catch { return d; } };
const write = (k, v) => { try { window.localStorage.setItem(k, v); } catch { /* storage unavailable */ } };

export function useTheme() {
  const [dark, setDark] = useState(() => read("riftora-admin-theme", "light") === "dark");
  useEffect(() => { write("riftora-admin-theme", dark ? "dark" : "light"); }, [dark]);
  return [dark, () => setDark((d) => !d)];
}

export function Shell({ profile, can, current, notifications, dark, onToggleTheme, onSignOut, children }) {
  const items = allowedNav(can);
  const [collapsed, setCollapsed] = useState(() => read("riftora-admin-sidebar", "open") === "collapsed");
  const [drawer, setDrawer] = useState(false);
  const drawerRef = useRef(null);
  useEffect(() => { write("riftora-admin-sidebar", collapsed ? "collapsed" : "open"); }, [collapsed]);
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e) => { if (e.key === "Escape") setDrawer(false); };
    document.addEventListener("keydown", onKey);
    drawerRef.current?.querySelector("a")?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [drawer]);

  return (
    <div className="min-h-screen bg-sand-100 text-forest-900">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:bg-gold-400 focus:px-4 focus:py-2 focus:font-bold focus:text-[#0F3D3A]">Skip to content</a>

      {/* Desktop sidebar */}
      <aside className={`${SIDEBAR_BG} fixed inset-y-0 left-0 z-30 hidden flex-col transition-[width] duration-200 lg:flex ${collapsed ? "w-[4.5rem]" : "w-64"}`}>
        <SidebarBody items={items} current={current} collapsed={collapsed} />
      </aside>

      {/* Mobile drawer */}
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-[#061e1d]/60" onClick={() => setDrawer(false)} aria-hidden="true" />
          <aside ref={drawerRef} aria-label="Dashboard menu" className={`${SIDEBAR_BG} absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col shadow-2xl`}>
            <button type="button" onClick={() => setDrawer(false)} aria-label="Close menu" className="absolute right-2 top-3 rounded-full p-2 text-[#F2E6D6] hover:bg-white/10"><X size={20} aria-hidden="true" /></button>
            <SidebarBody items={items} current={current} collapsed={false} onPick={() => setDrawer(false)} />
          </aside>
        </div>
      )}

      <div className={`transition-[padding] duration-200 ${collapsed ? "lg:pl-[4.5rem]" : "lg:pl-64"}`}>
        <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b border-forest-800/10 bg-white/90 px-3 backdrop-blur sm:gap-3 sm:px-5">
          <button type="button" onClick={() => setDrawer(true)} aria-label="Open menu" className="rounded-full p-2.5 text-forest-800 hover:bg-forest-800/10 lg:hidden"><Menu size={22} aria-hidden="true" /></button>
          <button type="button" onClick={() => setCollapsed((c) => !c)} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-pressed={collapsed} className="hidden rounded-full p-2.5 text-forest-800 hover:bg-forest-800/10 lg:inline-flex">
            {collapsed ? <ChevronsRight size={20} aria-hidden="true" /> : <ChevronsLeft size={20} aria-hidden="true" />}
          </button>
          <SearchBox can={can} />
          <div className="ml-auto flex items-center gap-0.5 sm:gap-1">
            <button type="button" onClick={onToggleTheme} aria-pressed={dark} aria-label={dark ? "Switch to light theme" : "Switch to dark theme"} className="rounded-full p-2.5 text-forest-800 hover:bg-forest-800/10">
              {dark ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
            </button>
            <NotificationCentre items={notifications} can={can} />
            <UserMenu profile={profile} onSignOut={onSignOut} />
          </div>
        </header>
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-7xl overflow-x-hidden px-3 py-6 outline-none sm:px-6 sm:py-8">
          {children}
        </main>
        <footer className="px-6 pb-6 text-center text-xs text-forest-700">
          RIFTORA team dashboard · layout inspired by the MIT-licensed Tailwind Admin template (see THIRD_PARTY_NOTICES.md)
        </footer>
      </div>
    </div>
  );
}
