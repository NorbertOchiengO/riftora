import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Menu, X, ShoppingBag } from "lucide-react";
import { Logo } from "./Logo.jsx";
import { Button } from "./Button.jsx";
import { Link, NavLink, useLocation } from "../lib/router.jsx";
import { useCart } from "../lib/cartContext.jsx";
import { useBodyScrollLock } from "../lib/useBodyScrollLock.js";

export const navLinks = [
  { label: "Experiences", to: "/experiences" },
  { label: "Campaigns", to: "/campaigns" },
  { label: "Shop", to: "/shop" },
  { label: "About", to: "/about" },
  { label: "How It Works", to: "/how-it-works" },
  { label: "Reviews", to: "/reviews" },
];

export function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const toggleRef = useRef(null);
  const { pathname } = useLocation();
  const { count } = useCart();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Close the mobile menu whenever the page changes.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useBodyScrollLock(open);

  // Escape closes the mobile menu; it also closes if the viewport grows past
  // the mobile breakpoint so scroll never stays locked.
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = (e) => e.matches && setOpen(false);
    window.addEventListener("keydown", onKey);
    mq.addEventListener("change", onChange);
    return () => {
      window.removeEventListener("keydown", onKey);
      mq.removeEventListener("change", onChange);
    };
  }, [open]);

  const linkClass =
    "relative py-1 text-sm font-semibold text-forest-700 transition-colors hover:text-forest-900 after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:origin-left after:scale-x-0 after:rounded-full after:bg-gold-500 after:transition-transform hover:after:scale-x-100";

  return (
    <motion.header
      initial={{ y: -80, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      className={`fixed inset-x-0 top-0 z-50 border-b bg-sand-100/95 backdrop-blur-md transition-shadow duration-300 ${
        scrolled ? "border-forest-800/15 shadow-sm shadow-forest-900/10" : "border-forest-800/10"
      }`}
    >
      <nav aria-label="Main" className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-2.5 sm:px-8">
        <Link to="/" className="shrink-0 rounded-lg" aria-label="RIFTORA home">
          <Logo className="h-14 sm:h-16" alt="" />
        </Link>

        <ul className="hidden items-center gap-6 lg:flex">
          {navLinks.map((l) => (
            <li key={l.to}>
              <NavLink to={l.to} className={linkClass} activeClassName="text-forest-900 after:scale-x-100">
                {l.label}
              </NavLink>
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-2">
          <Link
            to="/cart"
            aria-label={count > 0 ? `Cart, ${count} item${count === 1 ? "" : "s"}` : "Cart, empty"}
            className="relative inline-flex h-11 w-11 items-center justify-center rounded-full text-forest-800 transition-colors hover:bg-forest-800/10"
          >
            <ShoppingBag size={21} aria-hidden="true" />
            {count > 0 && (
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-gold-400 px-1 text-[11px] font-bold text-forest-900"
              >
                {count}
              </span>
            )}
          </Link>
          {/* Wrapper hides it below lg: the Button's own inline-flex would override `hidden`. */}
          <div className="hidden lg:block">
            <Button to="/plan" variant="forest" size="sm">
              Plan Your Getaway
            </Button>
          </div>
          <button
            ref={toggleRef}
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-forest-800 transition-colors hover:bg-forest-800/10 lg:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="mobile-menu"
          >
            {open ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
          </button>
        </div>
      </nav>

      <AnimatePresence>
        {open && (
          <motion.div
            id="mobile-menu"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.3, ease: "easeInOut" }}
            className="max-h-[calc(100svh-4.5rem)] overflow-y-auto border-t border-forest-800/10 bg-sand-100 lg:hidden"
          >
            <ul className="flex flex-col gap-1 px-5 py-4">
              {navLinks.map((l) => (
                <li key={l.to}>
                  <NavLink
                    to={l.to}
                    className="block rounded-lg px-3 py-3 text-base font-semibold text-forest-700 transition-colors hover:bg-forest-800/5"
                    activeClassName="bg-forest-800/10 text-forest-900"
                  >
                    {l.label}
                  </NavLink>
                </li>
              ))}
              <li className="pt-2">
                <Button to="/plan" variant="forest" size="lg" className="w-full">
                  Plan Your Getaway
                </Button>
              </li>
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.header>
  );
}
