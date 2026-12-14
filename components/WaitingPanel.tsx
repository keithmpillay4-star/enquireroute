import type { Overview } from "../lib/overview";

/** Side note on the review page: what is waiting, by category. Plain text, no box (the bar above does the drawing). */
export function WaitingPanel({ overview }: { overview: Overview }) {
  return (
    <aside aria-label="Waiting overview" className="lg:sticky lg:top-6">
      <h2 className="text-sm font-medium">Waiting by category</h2>
      {overview.waiting === 0 ? (
        <p className="mt-3 text-sm text-ink-2">Nothing is waiting for a decision</p>
      ) : (
        <ul className="mt-3 divide-y divide-line border-y border-line" data-testid="waiting-by-category">
          {overview.byCategory.map((c) => (
            <li key={c.label} className="flex h-8 items-center justify-between text-sm">
              <span className="text-ink-2">{c.label}</span>
              <span className="font-mono text-[13px] tabular-nums">{c.count}</span>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
