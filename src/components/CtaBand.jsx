import { Button } from "./Button.jsx";

/** Terracotta call-to-action band that closes a page. */
export function CtaBand({ title = "Ready for your next journey?", body = "Tell us what you have in mind and the RIFTORA team will take it from there.", cta = "Plan Your Getaway", to = "/plan" }) {
  return (
    <section className="bg-clay-400 py-14 sm:py-16">
      <div className="mx-auto flex max-w-7xl flex-col items-start gap-6 px-5 sm:px-8 md:flex-row md:items-center md:justify-between">
        <div className="max-w-2xl">
          <h2 className="font-display text-3xl font-semibold leading-tight text-forest-950 text-balance sm:text-4xl">{title}</h2>
          <p className="mt-3 text-lg text-forest-950/85 text-pretty">{body}</p>
        </div>
        <Button to={to} variant="forest" size="lg" className="shrink-0">
          {cta}
        </Button>
      </div>
    </section>
  );
}
