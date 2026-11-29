import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";

/**
 * A small History-API router (no extra dependency).
 *
 *   <Router routes={{ "/": Home, "/shop": Shop }} notFound={NotFound} />
 *   <Link to="/shop?category=beach">…</Link>
 *   navigate("/plan")
 *
 * Production hosting must serve index.html for unknown paths (see README:
 * `public/_redirects` and `vercel.json` are included).
 */

const RouterContext = createContext({ pathname: "/", search: "", hash: "" });

function readLocation() {
  const { pathname, search, hash } = window.location;
  return { pathname: normalize(pathname), search, hash };
}

export function normalize(path) {
  if (!path || path === "/") return "/";
  return path.replace(/\/+$/, "") || "/";
}

/** Programmatic navigation. Works from anywhere (components, handlers, providers). */
export function navigate(to, { replace = false } = {}) {
  const url = new URL(to, window.location.origin);
  const next = url.pathname + url.search + url.hash;
  const current = window.location.pathname + window.location.search + window.location.hash;
  if (next !== current) {
    window.history[replace ? "replaceState" : "pushState"](null, "", next);
  }
  // Always notify, so clicking a link to the current page still resets scroll.
  window.dispatchEvent(new Event("riftora:navigate"));
}

export function Router({ routes, notFound: NotFound, children }) {
  const [location, setLocation] = useState(readLocation);

  useEffect(() => {
    const update = () => setLocation(readLocation());
    window.addEventListener("popstate", update);
    window.addEventListener("riftora:navigate", update);
    return () => {
      window.removeEventListener("popstate", update);
      window.removeEventListener("riftora:navigate", update);
    };
  }, []);

  // New page: scroll to the hash target (if any) or the top, then move focus to
  // <main> so keyboard and screen-reader users start at the new content.
  useLayoutEffect(() => {
    if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
  }, []);
  useEffect(() => {
    const target = location.hash ? document.getElementById(location.hash.slice(1)) : null;
    if (target) {
      target.scrollIntoView({ block: "start" });
    } else {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
    const main = document.getElementById("main");
    if (main) main.focus({ preventScroll: true });
  }, [location.pathname, location.hash]);

  const Page = routes[location.pathname] ?? NotFound;
  const value = useMemo(() => location, [location]);
  return (
    <RouterContext.Provider value={value}>
      {children ? children(Page) : <Page />}
    </RouterContext.Provider>
  );
}

export function useLocation() {
  return useContext(RouterContext);
}

export function useSearchParams() {
  const { search } = useLocation();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const set = useCallback((next, options) => {
    const sp = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(next)) {
      if (v === null || v === undefined || v === "") sp.delete(k);
      else sp.set(k, v);
    }
    const qs = sp.toString();
    navigate(window.location.pathname + (qs ? `?${qs}` : ""), options);
  }, []);
  return [params, set];
}

const isModifiedEvent = (e) => e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0;

export function Link({ to, onClick, target, children, ...rest }) {
  const external = /^(https?:|mailto:|tel:)/i.test(to);
  function handleClick(e) {
    onClick?.(e);
    if (e.defaultPrevented || external || target === "_blank" || isModifiedEvent(e)) return;
    e.preventDefault();
    navigate(to);
  }
  return (
    <a href={to} target={target} onClick={handleClick} {...rest}>
      {children}
    </a>
  );
}

/** Link that knows whether it points at the current page (for nav highlighting). */
export function NavLink({ to, className, activeClassName = "", children, ...rest }) {
  const { pathname } = useLocation();
  const path = to.split(/[?#]/)[0];
  const active = path === "/" ? pathname === "/" : pathname === path || pathname.startsWith(`${path}/`);
  return (
    <Link
      to={to}
      aria-current={active ? "page" : undefined}
      className={`${className ?? ""} ${active ? activeClassName : ""}`}
      {...rest}
    >
      {children}
    </Link>
  );
}
