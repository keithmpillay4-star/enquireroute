import type { CaseStats } from "../lib/cases";

// From enquiry to quote to an answer. Counted from stored data; won and lost are marked by the owner.
export function CasesStrip({ stats, sending = false }: { stats: CaseStats; sending?: boolean }) {
  if (stats.quoted === 0) return null;
  const items: [string, string | number][] = [
    [sending ? "Quotes approved" : "Quotes sent to drafts", stats.quoted],
    ["Waiting for an answer", stats.awaiting_answer],
    ...(stats.not_seen_sent ? ([["Not yet seen in sent mail", stats.not_seen_sent]] as [string, number][]) : []),
    ["Followed up", stats.followed_up],
    ["Booked", stats.won],
    ["Not booked", stats.lost],
    ["Median hours to quote", stats.median_hours_to_quote ?? "-"],
  ];
  return (
    <section aria-label="Quotes" className="mt-6">
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
        {items.map(([k, v]) => (
          <div key={k} className="flex gap-2"><dt className="text-ink-3">{k}</dt><dd className="font-mono tabular-nums">{v}</dd></div>
        ))}
      </dl>
    </section>
  );
}
