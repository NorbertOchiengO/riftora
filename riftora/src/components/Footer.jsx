import { Logo } from "./Logo.jsx";
import { Button } from "./Button.jsx";
import { Link } from "../lib/router.jsx";
import { BRAND } from "../data/brand.js";

const year = new Date().getFullYear();

const explore = [
  { label: "Experiences", to: "/experiences" },
  { label: "Campaigns", to: "/campaigns" },
  { label: "Shop", to: "/shop" },
  { label: "About", to: "/about" },
  { label: "How It Works", to: "/how-it-works" },
  { label: "Reviews", to: "/reviews" },
  { label: "FAQ", to: "/faq" },
];

export function Footer() {
  return (
    <footer className="on-forest border-t border-gold-400/30 bg-forest-800 pt-16 pb-8 text-sand-200">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="grid gap-10 md:grid-cols-3">
          <div>
            {/* The logo artwork is dark green, so it sits on a Warm Sand plate. */}
            <Link to="/" aria-label="RIFTORA home" className="inline-block rounded-2xl bg-sand-200 p-3">
              <Logo className="h-20" alt="RIFTORA" />
            </Link>
            <p className="mt-5 font-display text-xl font-semibold text-sand-50">{BRAND.tagline}</p>
            <p className="mt-2 max-w-xs text-sm leading-relaxed text-sand-200/70 text-pretty">
              A Kenyan travel and experience-discovery platform for individuals, couples, families and groups.
            </p>
          </div>

          <nav aria-label="Footer">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-gold-400">Explore</h2>
            <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2.5 sm:max-w-xs">
              {explore.map((l) => (
                <li key={l.to}>
                  <Link to={l.to} className="text-sm text-sand-200/80 transition-colors hover:text-gold-400">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-gold-400">Take the next step</h2>
            <p className="mt-4 text-sm leading-relaxed text-sand-200/75 text-pretty">
              Enquire about an experience, or send a booking request where one is offered.
            </p>
            <Button to="/plan" variant="gold" size="sm" className="mt-4">
              Plan Your Getaway
            </Button>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-6 sm:flex-row">
          <p className="text-xs text-sand-200/60">
            © {year} {BRAND.name}. {BRAND.tagline}
          </p>
        </div>
      </div>
    </footer>
  );
}
