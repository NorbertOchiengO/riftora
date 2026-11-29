import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Info, Loader2, Search, X, XCircle } from "lucide-react";
import { Link } from "../../lib/router.jsx";
import { useBodyScrollLock } from "../../lib/useBodyScrollLock.js";
import { useFocusTrap } from "../../lib/useFocusTrap.js";

/* ------------------------------------------------------------------ badges */
const BADGE = {
  pending: "bg-gold-200 text-forest-900",
  new: "bg-gold-200 text-forest-900",
  review: "bg-gold-200 text-forest-900",
  draft: "bg-sand-300 text-forest-900",
  confirmed: "bg-forest-800 text-sand-50",
  approved: "bg-forest-800 text-sand-50",
  published: "bg-forest-800 text-sand-50",
  converted: "bg-forest-800 text-sand-50",
  completed: "bg-forest-100 text-forest-900",
  replied: "bg-forest-100 text-forest-900",
  in_progress: "bg-forest-100 text-forest-900",
  open: "bg-forest-100 text-forest-900",
  planning: "bg-sand-300 text-forest-900",
  fully_booked: "bg-gold-200 text-forest-900",
  preparation: "bg-gold-200 text-forest-900",
  rejected: "bg-clay-100 text-clay-800",
  cancelled: "bg-clay-100 text-clay-800",
  closed: "bg-sand-300 text-forest-900",
  unpublished: "bg-sand-300 text-forest-900",
  archived: "bg-sand-300 text-forest-900",
  full: "bg-clay-100 text-clay-800",
  awaiting_payment: "bg-gold-200 text-forest-900",
  paid: "bg-forest-800 text-sand-50",
  payment_failed: "bg-clay-100 text-clay-800",
  packed: "bg-forest-100 text-forest-900",
  dispatched: "bg-forest-100 text-forest-900",
  delivered: "bg-forest-800 text-sand-50",
  "built-in": "bg-forest-100 text-forest-900",
  succeeded: "bg-forest-800 text-sand-50",
  failed: "bg-clay-100 text-clay-800",
  initiated: "bg-gold-200 text-forest-900",
};
export const statusLabel = (s) => (s ? String(s).replace(/_/g, " ") : "");

export function StatusBadge({ status, className = "" }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-3 py-1 text-xs font-bold capitalize ${BADGE[status] ?? "bg-sand-300 text-forest-900"} ${className}`}>
      {statusLabel(status)}
    </span>
  );
}

/* ----------------------------------------------------------------- surfaces */
export function Card({ className = "", children, ...rest }) {
  return (
    <div className={`rounded-2xl border border-forest-800/10 bg-white p-4 shadow-sm shadow-forest-900/5 sm:p-5 ${className}`} {...rest}>
      {children}
    </div>
  );
}

export function CardTitle({ title, hint, children }) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <h2 className="text-lg font-bold text-forest-900">{title}</h2>
        {hint && <p className="text-sm text-forest-700">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

const STAT_TONES = {
  gold: "bg-gold-100 text-gold-800 dark-tone-gold",
  forest: "bg-forest-50 text-forest-800",
  clay: "bg-clay-100 text-clay-800",
  sand: "bg-sand-300/60 text-forest-800",
};

/** Tinted KPI tile (pattern borrowed from the reference dashboard). */
export function StatCard({ label, value, icon: Icon, tone = "forest", hint, to }) {
  const inner = (
    <div className={`flex h-full flex-col items-center justify-center rounded-2xl p-5 text-center ${STAT_TONES[tone]}`}>
      {Icon && <Icon size={28} aria-hidden="true" className="mb-2 opacity-90" />}
      <p className="text-sm font-semibold">{label}</p>
      <p className="mt-1 text-3xl font-extrabold tabular-nums">{value ?? "—"}</p>
      {hint && <p className="mt-1 text-xs opacity-80">{hint}</p>}
    </div>
  );
  return to ? (
    <Link to={to} className="block rounded-2xl transition-transform hover:-translate-y-0.5 focus-visible:outline-2">
      {inner}
    </Link>
  ) : inner;
}

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-extrabold text-forest-900 sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-forest-700">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}
// Back-compat with the first dashboard's panels
export const PanelHeader = ({ title, count, children }) => (
  <PageHeader title={count !== undefined ? `${title} (${count})` : title}>{children}</PageHeader>
);

/* ------------------------------------------------------------------ buttons */
const TONES = {
  forest: "bg-forest-800 text-sand-50 hover:bg-forest-600",
  gold: "btn-gold-fixed bg-gold-400 hover:bg-gold-300",
  clay: "btn-clay-fixed bg-clay-700 hover:bg-clay-800",
  quiet: "border border-forest-800/30 text-forest-800 hover:bg-forest-800/5",
  ghost: "text-forest-800 hover:bg-forest-800/10",
};
export function Btn({ tone = "forest", size = "md", loading = false, className = "", children, disabled, ...rest }) {
  const pad = size === "sm" ? "px-3 py-1.5 text-xs" : "px-4 py-2.5 text-sm";
  return (
    <button
      type="button"
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${pad} ${TONES[tone]} ${className}`}
      {...rest}
    >
      {loading && <Loader2 size={15} aria-hidden="true" className="animate-spin" />}
      {children}
    </button>
  );
}
export const ABtn = Btn;

/* -------------------------------------------------------------------- misc */
export function Notice({ tone = "info", children, className = "" }) {
  const tones = {
    info: "border-forest-800/20 bg-forest-50 text-forest-900",
    error: "border-clay-400 bg-clay-100 text-clay-800",
    ok: "border-forest-800/30 bg-forest-100 text-forest-900",
    warn: "border-gold-500 bg-gold-100 text-forest-900",
  };
  const Icon = { info: Info, error: XCircle, ok: CheckCircle2, warn: AlertTriangle }[tone];
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`flex gap-2.5 rounded-xl border px-4 py-3 text-sm ${tones[tone]} ${className}`}>
      <Icon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

export function Spinner({ label = "Loading…" }) {
  return (
    <p role="status" className="flex items-center gap-2 py-8 text-sm text-forest-700">
      <Loader2 size={18} aria-hidden="true" className="animate-spin" /> {label}
    </p>
  );
}

export function EmptyState({ icon: Icon, title, children, action }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-forest-800/25 px-6 py-12 text-center">
      {Icon && <Icon size={34} aria-hidden="true" className="text-forest-500" />}
      <p className="mt-3 text-base font-bold text-forest-900">{title}</p>
      {children && <p className="mt-1 max-w-md text-sm text-forest-700">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder = "Search…", label = "Search", className = "" }) {
  return (
    <div className={`relative ${className}`}>
      <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-forest-500" />
      <input
        type="search"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-full border border-forest-800/20 bg-white py-2.5 pl-10 pr-4 text-sm text-forest-900 placeholder:text-forest-500 focus:outline-none focus:ring-2 focus:ring-gold-500/70"
      />
    </div>
  );
}

export const inputCls = (invalid) =>
  `w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-forest-900 placeholder:text-forest-500 focus:outline-none focus:ring-2 focus:ring-gold-500/70 ${invalid ? "border-clay-600" : "border-forest-800/25"}`;

export function FormField({ id, label, error, hint, required, children }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-forest-800">
        {label}
        {required && <span aria-hidden="true" className="text-clay-600"> *</span>}
      </label>
      {children}
      {hint && !error && <p id={`${id}-hint`} className="mt-1 text-xs text-forest-700">{hint}</p>}
      {error && <p id={`${id}-err`} role="alert" className="mt-1 text-sm font-medium text-clay-700">{error}</p>}
    </div>
  );
}

export function Pills({ options, value, onChange, label }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-full border px-3.5 py-1.5 text-sm font-semibold capitalize transition-colors ${value === o.value ? "border-forest-800 bg-forest-800 text-sand-50" : "border-forest-800/30 text-forest-800 hover:bg-forest-800/5"}`}
        >
          {o.label}
          {o.count !== undefined && <span className="ml-1.5 opacity-80">({o.count})</span>}
        </button>
      ))}
    </div>
  );
}

export function Pagination({ page, pageSize, total, onPage }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav aria-label="Pagination" className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-forest-700">
      <p>Showing {from}–{to} of {total}</p>
      <div className="flex items-center gap-2">
        <Btn tone="quiet" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
          <ChevronLeft size={15} aria-hidden="true" /> Prev
        </Btn>
        <span className="font-semibold text-forest-900">Page {page} of {pages}</span>
        <Btn tone="quiet" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">
          Next <ChevronRight size={15} aria-hidden="true" />
        </Btn>
      </div>
    </nav>
  );
}

export const th = "px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-forest-700";
export const td = "px-4 py-3 align-top text-sm text-forest-900";
export function TableWrap({ children, label }) {
  return (
    <div className="relative overflow-x-auto rounded-2xl border border-forest-800/10 bg-white">
      <table aria-label={label} className="min-w-full divide-y divide-forest-800/10">{children}</table>
    </div>
  );
}

/* -------------------------------------------------------------------- dates */
export const fmtDate = (v) => {
  if (!v) return "—";
  const d = new Date(String(v).length === 10 ? `${v}T00:00:00` : v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
};
export const fmtDateTime = (v) => {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};
export const ago = (v) => {
  const s = Math.max(0, (Date.now() - new Date(v).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return fmtDate(v);
};
export const todayISO = () => new Date().toLocaleDateString("en-CA");

/* -------------------------------------------------------------- data hooks */
export function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Plain list loader with reload(). `fetcher` returns a supabase query. */
export function useRows(fetcher, deps = []) {
  const [state, setState] = useState({ rows: null, error: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    Promise.resolve(fetcher()).then(({ data, error }) => {
      if (cancelled) return;
      if (error) setState({ rows: null, error: "Couldn't load this list. Check your connection and try again." });
      else setState({ rows: data ?? [], error: null });
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, ...deps]);
  return { ...state, reload: useCallback(() => setTick((t) => t + 1), []) };
}

/**
 * Server-side pagination. `build(range)` must return a supabase query that
 * asked for { count: "exact" }, already filtered/sorted; we apply the range.
 */
export function usePaged(build, deps = [], pageSize = 20) {
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ rows: null, total: 0, error: null, loading: true });
  const [tick, setTick] = useState(0);
  const key = JSON.stringify(deps);
  useEffect(() => { setPage(1); }, [key]);
  useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    const from = (page - 1) * pageSize;
    Promise.resolve(build(from, from + pageSize - 1)).then(({ data, error, count }) => {
      if (cancelled) return;
      if (error) setState({ rows: null, total: 0, error: "Couldn't load this list. Check your connection and try again.", loading: false });
      else setState({ rows: data ?? [], total: count ?? (data?.length ?? 0), error: null, loading: false });
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, tick, key]);
  return { ...state, page, pageSize, setPage, reload: useCallback(() => setTick((t) => t + 1), []) };
}

/** Escape LIKE wildcards and PostgREST filter delimiters in user text. */
export const likeSafe = (s) => String(s).trim().replace(/[%_\\,()*]/g, " ").replace(/\s+/g, " ").slice(0, 80);

/* --------------------------------------------------------------- popovers */
export function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return { open, setOpen, ref, toggle: () => setOpen((o) => !o) };
}

/* ------------------------------------------------------------------ modals */
export function Modal({ open, onClose, title, children, footer, size = "md", labelledBy = "modal-title" }) {
  const panelRef = useRef(null);
  const closeRef = useRef(null);
  useBodyScrollLock(open);
  useFocusTrap(panelRef, open, { onEscape: onClose, initialFocusRef: closeRef });
  // If the focused control was disabled or removed (e.g. a Save button after
  // saving), focus falls back to <body> and the trap no longer sees Escape.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === "Escape" && (document.activeElement === document.body || !document.activeElement)) onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  const width = { sm: "max-w-md", md: "max-w-2xl", lg: "max-w-4xl" }[size];
  return createPortal(
    <div className="rift-admin-portal fixed inset-0 z-[80] overflow-y-auto bg-forest-950/60 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={labelledBy} className={`mx-auto my-6 w-[calc(100%-1.5rem)] ${width} rounded-2xl bg-white shadow-2xl sm:my-12`}>
        <div className="flex items-start justify-between gap-4 border-b border-forest-800/10 px-5 py-4">
          <h2 id={labelledBy} className="text-lg font-bold text-forest-900">{title}</h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-forest-700 hover:bg-forest-800/10">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="px-5 py-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-forest-800/10 px-5 py-4">{footer}</div>}
      </div>
    </div>,
    document.querySelector(".rift-admin") ?? document.body,
  );
}

export function ConfirmDialog({ open, title, children, confirmLabel = "Confirm", tone = "forest", busy = false, onConfirm, onCancel }) {
  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onCancel}
      title={title}
      size="sm"
      labelledBy="confirm-title"
      footer={
        <>
          <Btn tone="quiet" onClick={onCancel} disabled={busy}>Cancel</Btn>
          <Btn tone={tone} onClick={onConfirm} loading={busy}>{confirmLabel}</Btn>
        </>
      }
    >
      <div className="space-y-2 text-sm text-forest-800">{children}</div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ toasts */
const ToastContext = createContext({ push: () => {} });
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((tone, text) => {
    const id = Math.random().toString(36).slice(2);
    setItems((l) => [...l.slice(-3), { id, tone, text }]);
    setTimeout(() => setItems((l) => l.filter((t) => t.id !== id)), tone === "error" ? 7000 : 4000);
  }, []);
  const api = useMemo(() => ({ success: (t) => push("ok", t), error: (t) => push("error", t), info: (t) => push("info", t) }), [push]);
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-[90] flex w-[min(92vw,22rem)] flex-col gap-2">
        {items.map((t) => (
          <div key={t.id} role={t.tone === "error" ? "alert" : "status"} className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg ${t.tone === "error" ? "border-clay-400 bg-clay-100 text-clay-800" : t.tone === "ok" ? "border-forest-800/30 bg-forest-100 text-forest-900" : "border-forest-800/20 bg-white text-forest-900"}`}>
            {t.tone === "error" ? <XCircle size={18} aria-hidden="true" className="mt-0.5 shrink-0" /> : <CheckCircle2 size={18} aria-hidden="true" className="mt-0.5 shrink-0" />}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
export const useToast = () => useContext(ToastContext);
