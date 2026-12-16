import { PageHeader } from "../components/PageHeader.jsx";
import { Button } from "../components/Button.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";

export default function NotFound() {
  usePageMeta({ title: "Page not found" });
  return (
    <>
      <PageHeader eyebrow="404" title="This trail doesn't lead anywhere.">
        The page you were looking for doesn't exist or has moved.
      </PageHeader>
      <section className="bg-sand-200 py-16">
        <div className="mx-auto flex max-w-7xl flex-wrap gap-3 px-5 sm:px-8">
          <Button to="/" variant="forest">Back to home</Button>
          <Button to="/experiences" variant="outline-light">Explore experiences</Button>
        </div>
      </section>
    </>
  );
}
