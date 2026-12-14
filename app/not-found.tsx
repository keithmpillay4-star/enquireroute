import Link from "next/link";

/** Shown for an unknown address or an enquiry that does not exist (or was deleted). */
export default function NotFound() {
  return (
    <section aria-labelledby="not-found-title" className="card mx-auto max-w-xl p-6 sm:p-8">
      <h2 id="not-found-title" className="text-2xl font-medium">That page was not found</h2>
      <p className="mt-3 text-ink-2">
        The enquiry may have been deleted, or the address may be wrong.
      </p>
      <p className="mt-6">
        <Link href="/" className="rounded-sm text-sm text-ink-2 underline decoration-ink-3/60 underline-offset-4 hover:text-ink hover:decoration-ink">
          Back to the list
        </Link>
      </p>
    </section>
  );
}
