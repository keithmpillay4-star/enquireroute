/**
 * Prices worked out in code from the owner's price list, never by the model.
 *
 * The list is a table under a "## Price list" heading in business.md:
 *
 *   | Item      | Days               | Hours | Price  |
 *   | Main hall | Monday to Thursday | 4     | R1,200 |
 *   | Extra hour|                    | 1     | R250   |
 *
 * Only Item and Price are required. A row without Hours is a fixed price (a haircut); a row without
 * Days applies every day. "Extra hour" is added to a shorter block. A price such as "from R650" is
 * not exact, so it is never quoted. When something cannot be priced, the answer says why.
 */
export const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;

export type Rate = { item: string; days: number[] | null; hours: number | null; cents: number };
export type PriceList = { currency: string; rates: Rate[]; extraHourCents: number | null; items: string[] };

export type Details = {
  item?: string;
  /** yyyy-mm-dd */
  date?: string;
  /** 0 (Sunday) to 6, when only a day name is known. */
  weekday?: number;
  hours?: number;
  guests?: number;
  /** HH:MM */
  start?: string;
  /** A start time was mentioned but cannot be told. */
  startUnclear?: boolean;
  /** Some detail was seen only by the AI: the owner confirms before a reply is suggested. */
  unconfirmed?: boolean;
  /** Set by the AI reading: why the owner should price this themselves. */
  hold?: string;
  /** Set by the AI reading: which details only it saw. */
  checkNote?: string;
};

export type Quote =
  | { ok: true; cents: number; lines: string[]; notes: string[] }
  | { ok: false; missing: ("item" | "day" | "hours" | "start")[]; blocked: string | null };

export type QuoteRules = { latestEnd?: string; earliestStart?: string; depositPercent?: number; capacity?: Record<string, number>; holidays?: string[] };

export function parseDays(text: string): number[] | null {
  const t = text.toLowerCase().trim();
  if (!t || /^(any|all|every)\b/.test(t)) return null;
  const at = (w: string) => WEEKDAYS.indexOf(w as (typeof WEEKDAYS)[number]);
  const out = new Set<number>();
  const names = WEEKDAYS.join("|");
  for (const m of t.matchAll(new RegExp(`(${names})\\s*(?:to|-)\\s*(${names})`, "g"))) {
    for (let d = at(m[1]); ; d = (d + 1) % 7) {
      out.add(d);
      if (d === at(m[2])) break;
    }
  }
  for (const m of t.matchAll(new RegExp(names, "g"))) out.add(at(m[0]));
  return out.size ? [...out].sort((a, b) => a - b) : null;
}

export function parsePriceList(facts: string): PriceList {
  const list: PriceList = { currency: "R", rates: [], extraHourCents: null, items: [] };
  const section = /^##\s*price list[^\n]*\n([\s\S]*?)(?=^##\s|(?![\s\S]))/im.exec(facts.replace(/\r\n/g, "\n"))?.[1] ?? "";
  const rows = section.split("\n").filter((l) => l.trim().startsWith("|")).map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
  if (rows.length < 2) return list;
  const head = rows[0].map((h) => h.toLowerCase());
  const col = (name: string) => head.findIndex((h) => h.startsWith(name));
  const [iItem, iDays, iHours, iPrice] = [col("item"), col("day"), col("hour"), col("price")];
  if (iItem < 0 || iPrice < 0) return list;
  for (const row of rows.slice(1)) {
    const price = /^([^\d\s]{0,3})\s?(\d[\d, ]*(?:\.\d{2})?)$/.exec(row[iPrice] ?? "");
    const item = row[iItem] ?? "";
    if (!price || !item) continue;
    if (price[1]) list.currency = price[1];
    const cents = Math.round(Number(price[2].replace(/[, ]/g, "")) * 100);
    if (/^extra hour/i.test(item)) {
      list.extraHourCents = cents;
      continue;
    }
    const hours = iHours >= 0 && /^\d{1,2}$/.test(row[iHours] ?? "") ? Number(row[iHours]) : null;
    list.rates.push({ item, days: iDays >= 0 ? parseDays(row[iDays] ?? "") : null, hours, cents });
  }
  list.items = [...new Set(list.rates.map((r) => r.item))];
  return list;
}

export function money(cents: number, currency: string): string {
  const [whole, part] = (cents / 100).toFixed(2).split(".");
  return `${currency}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${part === "00" ? "" : `.${part}`}`;
}

export function weekdayOf(d: Details): number | undefined {
  if (d.date) {
    const t = Date.parse(`${d.date}T00:00:00Z`);
    if (!Number.isNaN(t)) return new Date(t).getUTCDay();
  }
  return d.weekday;
}

/** A listed date, or the Monday after one that falls on a Sunday (South African rule). */
export function isHoliday(date: string, holidays: readonly string[]): boolean {
  const listed = (d: string) => holidays.includes(d) || holidays.includes(d.slice(5));
  if (listed(date)) return true;
  const t = Date.parse(`${date}T00:00:00Z`);
  return new Date(t).getUTCDay() === 1 && listed(new Date(t - 86_400_000).toISOString().slice(0, 10));
}

const hourOf = (hhmm: string) => Number(hhmm.slice(0, 2)) + Number(hhmm.slice(3, 5)) / 60;

export function quoteFor(list: PriceList, d: Details, rules: QuoteRules = {}): Quote {
  const missing: ("item" | "day" | "hours" | "start")[] = [];
  if (d.hold) return { ok: false, missing: [], blocked: `Price this one yourself: ${d.hold}.` };
  const item = d.item ?? (list.items.length === 1 ? list.items[0] : undefined);
  if (!item || !list.items.includes(item)) return { ok: false, missing: ["item"], blocked: null };
  let rates = list.rates.filter((r) => r.item === item);
  if (d.date && rules.holidays && isHoliday(d.date, rules.holidays) && rates.some((r) => r.days)) {
    return { ok: false, missing: [], blocked: `${d.date} is a public holiday, which the price list does not cover.` };
  }
  const day = weekdayOf(d);
  if (rates.some((r) => r.days)) {
    if (day === undefined) missing.push("day");
    else {
      rates = rates.filter((r) => !r.days || r.days.includes(day));
      if (!rates.length) return { ok: false, missing: [], blocked: `No price is listed for ${item} on a ${WEEKDAYS[day][0].toUpperCase()}${WEEKDAYS[day].slice(1)}.` };
    }
  }
  const needsHours = list.rates.some((r) => r.item === item && r.hours !== null);
  if (needsHours && !d.hours) missing.push("hours");
  if (needsHours && rules.latestEnd && !d.start && d.startUnclear) missing.push("start");
  if (missing.length) return { ok: false, missing, blocked: null };
  if (rules.earliestStart && d.start && hourOf(d.start) < hourOf(rules.earliestStart)) {
    return { ok: false, missing: [], blocked: `That would start before ${rules.earliestStart}, which is not priced.` };
  }
  if (rules.latestEnd && d.start && d.hours && hourOf(d.start) + d.hours > hourOf(rules.latestEnd)) {
    return { ok: false, missing: [], blocked: `That would end after ${rules.latestEnd}, which is not priced.` };
  }

  const money_ = (c: number) => money(c, list.currency);
  let cents: number;
  let lines: string[];
  if (!needsHours) {
    cents = Math.min(...rates.map((r) => r.cents));
    lines = [`${item}: ${money_(cents)}`];
  } else {
    const hours = d.hours!;
    const exact = rates.find((r) => r.hours === hours);
    const options = rates.flatMap((r) => {
      const block = r.hours ?? hours;
      if (hours <= block) return [{ cents: r.cents, lines: [`${item}, ${block} hours: ${money_(r.cents)}`] }];
      if (list.extraHourCents === null) return [];
      const extra = (hours - block) * list.extraHourCents;
      return [{ cents: r.cents + extra, lines: [`${item}, ${block} hours: ${money_(r.cents)}`, `${hours - block} extra hour(s): ${money_(extra)}`] }];
    });
    // A block listed for exactly this length is the owner's price for it; otherwise the cheapest way.
    const best = exact ? options.find((o) => o.cents === exact.cents) : options.sort((a, b) => a.cents - b.cents)[0];
    if (!best) return { ok: false, missing: [], blocked: `No price covers ${hours} hours of ${item}.` };
    // Block plus extra hours must never undercut a shorter booking on the same list.
    const floor = Math.max(0, ...rates.filter((r) => r.hours !== null && r.hours <= hours).map((r) => r.cents));
    if (best.cents < floor) {
      return { ok: false, missing: [], blocked: `${hours} hours works out below the ${money_(floor)} you list for a shorter booking. Price this one yourself.` };
    }
    if (rules.latestEnd && !d.start && hours > 12) {
      return { ok: false, missing: [], blocked: `${hours} hours is too long to price without a start time.` };
    }
    ({ cents, lines } = best);
  }

  const notes: string[] = d.checkNote ? [d.checkNote] : [];
  const capacity = rules.capacity?.[item.toLowerCase()];
  if (needsHours && rules.latestEnd && !d.start && (d.hours ?? 0) >= 8) notes.push(`No start time given: check it ends by ${rules.latestEnd}.`);
  if (capacity && d.guests && d.guests > capacity) return { ok: false, missing: [], blocked: `${d.guests} guests is more than ${item} holds (${capacity}).` };
  if (rates.some((r) => r.days)) notes.push("Check that the date is not a public holiday, and that it is free.");
  return { ok: true, cents, lines, notes };
}

/** "main hall 120, garden courtyard 60" */
export function parseCapacity(value: string | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of (value ?? "").split(",")) {
    const m = /^(.*\S)\s+(\d{1,5})$/.exec(part.trim());
    if (m) out[m[1].toLowerCase()] = Number(m[2]);
  }
  return out;
}
