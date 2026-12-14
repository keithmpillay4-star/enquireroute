"use client";

import Link from "next/link";

/** Shown when a page throws (for example the database file is missing or a setting is invalid). Plain and calm. */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section aria-labelledby="error-title" className="card mx-auto max-w-xl p-6 sm:p-8">
      <h2 id="error-title" className="text-2xl font-medium">Something went wrong</h2>
      <p className="mt-3 text-ink-2">
        This page could not be shown. Your enquiries are safe. Try again, or go back to the list. If it keeps
        happening, check the terminal where the app is running for the reason.
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <button type="button" onClick={() => reset()} className="btn btn-primary">
          Try again
        </button>
        <Link href="/" className="rounded-sm text-sm text-ink-2 underline decoration-ink-3/60 underline-offset-4 hover:text-ink hover:decoration-ink">
          Back to the list
        </Link>
      </div>
    </section>
  );
}
