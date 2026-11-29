import { Link } from "../lib/router.jsx";

const base =
  "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-all duration-200 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60";

const variants = {
  // Deep Forest button for light (sand) surfaces.
  forest: "bg-forest-800 text-sand-50 hover:bg-forest-600",
  // Golden Hour button for forest surfaces and key calls to action.
  gold: "bg-gold-400 text-forest-900 hover:bg-gold-300",
  // Terracotta secondary button.
  clay: "bg-clay-400 text-forest-950 hover:bg-clay-300",
  // Quiet outlines.
  "outline-light": "border border-forest-800/40 text-forest-800 hover:border-forest-800 hover:bg-forest-800/5",
  "outline-dark": "border border-sand-200/40 text-sand-50 hover:border-gold-400 hover:bg-white/5",
};

const sizes = {
  sm: "px-4 py-2 text-sm",
  md: "px-6 py-3 text-sm sm:text-base",
  lg: "px-7 py-3.5 text-base",
};

/** One button for the whole site: renders a router Link, an <a>, or a <button>. */
export function Button({ variant = "forest", size = "md", to, href, className = "", children, ...rest }) {
  const cls = `${base} ${variants[variant]} ${sizes[size]} ${className}`;
  if (to) return <Link to={to} className={cls} {...rest}>{children}</Link>;
  if (href) return <a href={href} className={cls} {...rest}>{children}</a>;
  return <button type="button" className={cls} {...rest}>{children}</button>;
}
