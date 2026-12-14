import { money, WEEKDAYS } from "../lib/quote";
import type { CaseView } from "../lib/cases";

const STAGE: Record<CaseView["case"]["stage"], string> = {
  new: "New", asked: "Waiting for details", quoted: "Quoted, waiting for an answer", won: "Won", lost: "Lost",
};
const input = "mt-1 w-full rounded-[4px] border border-line bg-surface px-2 py-1.5 text-sm";
const label = "block text-[13px] text-ink-2";

// The quote for this customer's case. Code works it out from the price list; the model is not involved.
export function QuoteCard({ view, waiting, save, outcome }: {
  view: CaseView;
  waiting: boolean;
  save: (form: FormData) => Promise<void>;
  outcome: (form: FormData) => Promise<void>;
}) {
  const { case: c, list, quote } = view;
  const d = c.details;
  return (
    <section aria-label="Quote" className="card p-4">
      <h3 className="text-sm font-medium">Quote</h3>
      <p className="mt-1 text-[13px] text-ink-3" data-field="stage">{STAGE[c.stage]}</p>
      {quote.ok ? (
        <>
          <p className="mt-2 font-serif text-2xl" data-field="total">{money(quote.cents, list.currency)}</p>
          <ul className="text-[13px] text-ink-2">{quote.lines.map((l) => <li key={l}>{l}</li>)}</ul>
          {quote.notes.length ? <ul className="mt-1 list-disc pl-5 text-[13px] text-warn">{quote.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
        </>
      ) : (
        <p className="mt-2 text-sm text-ink-2" data-field="no-quote">
          {quote.blocked ?? `No price yet. Missing: ${quote.missing.map((m) => ({ item: "what they want", day: "the date", hours: "the number of hours", start: "the start time" })[m]).join(", ")}.`}
        </p>
      )}

      {waiting && d.unconfirmed ? (
        <p className="mt-2 text-[13px] text-warn">Check the details below, then press &ldquo;Work it out again&rdquo; to get the suggested reply.</p>
      ) : null}

      {waiting ? (
        <form action={save} className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3">
          <label className={`${label} col-span-2`}>What they want
            <select name="item" defaultValue={d.item ?? ""} className={input}>
              <option value="">Not known</option>
              {list.items.map((i) => <option key={i} value={i}>{i}</option>)}
            </select>
          </label>
          <label className={label}>Date<input type="date" name="date" defaultValue={d.date ?? ""} className={input} /></label>
          <label className={label}>Or day
            <select name="weekday" defaultValue={d.weekday ?? ""} className={input}>
              <option value="">Not known</option>
              {WEEKDAYS.map((w, i) => <option key={w} value={i}>{w[0].toUpperCase() + w.slice(1)}</option>)}
            </select>
          </label>
          <label className={label}>Hours<input type="number" name="hours" min={1} max={24} defaultValue={d.hours ?? ""} className={input} /></label>
          <label className={label}>Guests<input type="number" name="guests" min={1} max={9999} defaultValue={d.guests ?? ""} className={input} /></label>
          <label className={`${label} col-span-2`}>Start time<input type="time" name="start" defaultValue={d.start ?? ""} className={input} /></label>
          <button type="submit" className="btn btn-secondary col-span-2">Work it out again</button>
        </form>
      ) : null}

      {c.stage === "quoted" ? (
        <form action={outcome} className="mt-3 flex gap-2 border-t border-line pt-3">
          <button type="submit" name="outcome" value="won" className="btn btn-secondary">They booked</button>
          <button type="submit" name="outcome" value="lost" className="btn btn-secondary">They did not</button>
        </form>
      ) : null}
    </section>
  );
}
