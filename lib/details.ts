/**
 * Pulls the booking details out of an enquiry with plain patterns: free, repeatable and testable.
 * A wrong detail becomes a wrong price, so anything unclear is left unknown and the app asks.
 *
 * A key that is present but undefined means "the message talks about this, but not clearly". It
 * overwrites what an earlier message said, so an old value is never carried into a new quote.
 */
import { WEEKDAYS, type Details } from "./quote";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const pad = (n: number) => String(n).padStart(2, "0");

/** Only what this message adds: no quoted earlier mail, signature block or opening-hours lines. */
export function newText(body: string): string {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*(on\b.{0,200}\bwrote:\s*$|-{3,}\s*(original|forwarded) message|from:\s.*@|_{10,}|--\s*$)/i.test(l)) break;
    // A wrapped "On <date> ... wrote:" line, or an Outlook header block.
    if (/^\s*on\b.*\d/i.test(l) && lines.slice(i + 1, i + 4).some((n) => /wrote:\s*$/i.test(n))) break;
    if (/^\s*from:\s/i.test(l) && lines.slice(i + 1, i + 3).some((n) => /^\s*(sent|date|to):\s/i.test(n))) break;
    // An opening-hours line (usually a signature), not a sentence that happens to say "office hours".
    const hoursLine = /\b(office|opening|business|trading|working)\s+hours\b/i.test(l) && (/\b(office|opening|business|trading|working)\s+hours\s*[:\-–]/i.test(l) || l.trim().length < 60);
    if (/^\s*>/.test(l) || hoursLine) continue;
    out.push(l);
  }
  return out.join("\n");
}

const negated = (text: string, at: number) =>
  /\b(not|no|no longer|instead of|rather than|except|without|skip|forget|cancel|don't need|do not need|don't want|do not want|can't do|cannot do|can't make|cannot make)\s+((on|the|a|an|this|for)\s+)*$/.test(text.slice(Math.max(0, at - 40), at));

function iso(y: number, m: number, d: number): string | undefined {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : undefined;
}

const past = (date: string, now: number) => Date.parse(`${date}T23:59:59Z`) < now;

/** A date without a year means the next time it comes round. */
function nextTime(month: number, day: number, now: number): string | undefined {
  const year = new Date(now).getUTCFullYear();
  const soon = iso(year, month, day);
  return soon && !past(soon, now) ? soon : iso(year + 1, month, day);
}

type Found = { at: number; end: number; value: string | undefined };

/** Dates are day-first (South African usage). */
function datesIn(text: string, now: number): Found[] {
  const month = MONTHS.join("|");
  const out: Found[] = [];
  const add = (re: RegExp, value: (m: RegExpExecArray) => string | undefined) => {
    for (const m of text.matchAll(re)) out.push({ at: m.index, end: m.index + m[0].length, value: value(m as RegExpExecArray) });
  };
  const named = (day: string, name: string, year?: string) =>
    year ? iso(+year, MONTHS.indexOf(name) + 1, +day) : nextTime(MONTHS.indexOf(name) + 1, +day, now);
  add(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m) => iso(+m[1], +m[2], +m[3]));
  add(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, (m) => iso(+m[3], +m[2], +m[1]));
  add(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${month})\\b(?:\\s+(\\d{4}))?`, "g"), (m) => named(m[1], m[2], m[3]));
  add(new RegExp(`\\b(${month})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, "g"), (m) => named(m[2], m[1], m[3]));
  return out;
}

/** Short day names that are not also common words ("sat", "sun" are left out). */
const SHORT_DAYS = ["(?!x)x", "mon", "tues?", "wed", "thu(?:rs?)?", "fri", "(?!x)x"];

/** Two different wanted things joined by "and" (not "or"): the customer wants both. */
const JOINED = /\b(and|both|plus|also|as well( as)?|together with|along with|then)\b|&|\+/;
const EITHER = /\b(or|either|instead|rather)\b/;
function joinedPair<T>(text: string, found: readonly { at: number; end: number; value: T }[]): boolean {
  const sorted = [...found].sort((a, b) => a.at - b.at);
  for (let i = 0; i + 1 < sorted.length; i++) {
    if (sorted[i].value === sorted[i + 1].value) continue;
    const between = text.slice(sorted[i].end, sorted[i + 1].at);
    if (JOINED.test(between) && !EITHER.test(between)) return true;
  }
  return false;
}

/** Wording that adds time to the stated length: the total is then not known. */
const SETUP = String.raw`(set[ -]?up|setting up|clean[ -]?up|cleaning( up)?|clear(ing)? up|pack(ing)? (up|down|away)|break[ -]?down|tear[ -]?down|decorat\w*|early access)`;
const ADDED_TIME = [
  new RegExp(String.raw`\b${SETUP}\b[^.?!\n]{0,60}\b(hours?|hrs?|time|before|after|early|earlier|later)\b`),
  new RegExp(String.raw`\b(hours?|hrs?|time|before|after|early|earlier|later)\b[^.?!\n]{0,60}\b${SETUP}\b`),
  /(\bplus|\band|\banother|\bextra|\badditional|\bmore|\+)\s*(an?|one|\d{1,2}|half an?)\s*(extra\s+|more\s+|additional\s+)?(hours?|hrs?)\b/,
  /\b(an?|one|\d{1,2})\s+(extra|more|additional)\s+(hours?|hrs?)\b/,
  /\b(an?|the)\s+hour\s+(before|after|earlier|later|prior)\b/,
];

const REPEAT = new RegExp(
  [
    String.raw`\b(weekly|monthly|fortnightly|recurring|regular(ly)?|twice|thrice)\b`,
    String.raw`\bevery (other )?(week|month|day|weekend|${WEEKDAYS.join("|")})\b`,
    String.raw`\b(each|per) (week|month|session|booking|time|day)\b`,
    String.raw`\b(hours?|hrs?) each\b`,
    String.raw`\b(\d+|two|three|four|five|six) (times|sessions|bookings|events|evenings|mornings|afternoons|weekends)\b`,
    String.raw`\b(\d+|two|three|four|five|six)[ -](days?|nights?) (in a row|running|straight|consecutive)\b`,
    String.raw`\b(\d+|two|three|four|five|six) consecutive\b`,
    String.raw`\b(\d+|two|three)-day\b`,
    String.raw`\bfor (the )?(next |coming |following )?(\d+|two|three|four|five|six|several|a few) (weeks|months|days|sessions|weekends)\b`,
    String.raw`(^|[^a-z0-9])(\d+\s*x|x\s*\d+)(?![a-z0-9])`,
  ].join("|"),
);

/** Why the owner should price this one, read from the words alone. */
function holdReason(text: string, item: { several: boolean } | null): string | undefined {
  if (/\b(discount|waiv\w*|special (rate|price|deal|offer)|cheaper|negotiat\w*|best price|reduced|reduction)\b/.test(text)) return "the message asks about a discount or a special price";
  if (REPEAT.test(text)) return "the message asks for a repeat booking or more than one session";
  if (item?.several) return "the message asks for more than one space or service";
  return undefined;
}

/** The space or service. Null when none is mentioned; undefined when it is unclear. */
function itemIn(text: string, items: readonly string[]): { value: string | undefined; several: boolean } | null {
  const clean = (s: string) => s.replace(/[^a-z0-9 ]/g, "");
  const tails = items.map((i) => clean(i.toLowerCase()).split(/\s+/).pop()!);
  const hits = items.flatMap((item, n) => {
    // "the hall" for "Main hall": the last word, when only one item ends with it.
    const short = tails[n].length >= 3 && tails.filter((t) => t === tails[n]).length === 1;
    const full = clean(item.toLowerCase()).replace(/\s+/g, "\\s+");
    const found = [...text.matchAll(new RegExp(`\\b(?:${full}${short ? `|${tails[n]}` : ""})\\b`, "g"))];
    return found.map((m) => ({ item, at: m.index, end: m.index + m[0].length, ok: !negated(text, m.index) }));
  });
  if (!hits.length) return null;
  const ok = hits.filter((h) => h.ok);
  const wanted = [...new Set(ok.map((h) => h.item))];
  return { value: wanted.length === 1 ? wanted[0] : undefined, several: wanted.length > 1 && joinedPair(text, ok.map((h) => ({ ...h, value: h.item }))) };
}

type Time = { at: number; end: number; h: number; min: number; suffix?: string };
const clock = (t: Time, suffix = t.suffix) => (suffix === "pm" ? (t.h % 12) + 12 : suffix === "am" ? t.h % 12 : t.h) + t.min / 60;
const hhmm = (v: number) => `${pad(Math.floor(v))}:${pad(Math.round((v % 1) * 60))}`;

/** Start time, and the length when a range such as "18:00 to 23:00" is given. */
function timesIn(text: string): { start?: string; hours?: number; partHour?: boolean } | null {
  const all: Time[] = [...text.matchAll(/\b(\d{1,2})(?:[:h](\d{2}))?\s*(am|pm)?(?![a-z0-9])/g)]
    .map((m) => ({ at: m.index, end: m.index + m[0].length, h: +m[1], min: +(m[2] ?? 0), suffix: m[3], marked: Boolean(m[2] || m[3]) }))
    .filter((t) => t.h < 24 && t.min < 60);
  const marked = (t: Time) => (t as Time & { marked: boolean }).marked;
  for (let i = 0; i + 1 < all.length; i++) {
    const [a, b] = [all[i], all[i + 1]];
    if (!(marked(b) && /^\s*(to|-|–|till|until)\s*$/.test(text.slice(a.end, b.at)))) continue;
    // "6 to 11pm": the first time takes the second one's am or pm when that keeps it earlier.
    const from = clock(a, a.suffix ?? (b.suffix && a.h % 12 <= b.h % 12 ? b.suffix : undefined));
    const length = (clock(b) - from + 24) % 24;
    // Four and a half hours is not a length on the price list, and is not rounded.
    if (!Number.isInteger(length)) return { start: hhmm(from), partHour: true };
    return { start: hhmm(from), hours: length || undefined };
  }
  const starts = all.filter((t) => marked(t) && !/\b(until|till|by|before|end|ends|ending|close|closes)\s+(at\s+)?$/.test(text.slice(Math.max(0, t.at - 20), t.at)));
  if (!starts.length) return null;
  const distinct = [...new Set(starts.map((t) => hhmm(clock(t))))];
  return { start: distinct.length === 1 ? distinct[0] : undefined };
}

/**
 * holdWords: things the owner sells or arranges that are not on the price list (business.md
 * `quote_hold_words`, e.g. catering). A message asking about one is left to the owner, because a
 * price for the space alone would not be what the customer asked for.
 */
export function extractDetails(subject: string, body: string, items: readonly string[], now: number, holdWords: readonly string[] = []): Details {
  // A reply keeps the first message's subject, which may no longer be true.
  const heading = /^\s*(re|fw|fwd)\s*:/i.test(subject) ? "" : subject;
  // "four hours" reads the same as "4 hours".
  const text = `${heading}\n${newText(body)}`
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/\b(noon|midday)\b/g, "12:00")
    .replace(/\bmidnight\b/g, "00:00")
    .replace(new RegExp(`\\b(${WORDS.join("|")})(?=[\\s-]+(?:(?:or|to)\\s+\\w+\\s+)?(?:hours?|people|guests?)\\b)`, "g"), (w) => String(WORDS.indexOf(w) + 1));
  const out: Details = {};

  const item = itemIn(text, items);
  if (item) out.item = item.value;

  const dates = datesIn(text, now);
  const days = WEEKDAYS.flatMap((d, i) => [...text.matchAll(new RegExp(`\\b(${d}s?|${SHORT_DAYS[i]})\\b`, "g"))].map((m) => ({ day: i, at: m.index, end: m.index + m[0].length, ok: !negated(text, m.index) })));
  // "Monday and Tuesday", "12 and 19 June" style requests for more than one day: the owner prices those.
  const dayOf = (date: string | undefined) => (date ? new Date(`${date}T00:00:00Z`).getUTCDay() : -1);
  const mentions = [
    ...days.filter((d) => d.ok).map((d) => ({ at: d.at, end: d.end, value: `d${d.day}` })),
    ...dates.filter((d) => !negated(text, d.at)).map((d) => ({ at: d.at, end: d.end, value: d.value ?? `?${d.at}` })),
  ];
  // A day name written right next to its date ("Friday 12 June") is one mention, not two.
  const merged = mentions
    .sort((a, b) => a.at - b.at)
    .filter((m, i, all) => {
      const next = all[i + 1];
      return !(m.value.startsWith("d") && next && !next.value.startsWith("d") && /^[\s,]*(the\s+)?$/.test(text.slice(m.end, next.at)) && `d${dayOf(next.value)}` === m.value);
    });
  const month = MONTHS.join("|");
  const nth = String.raw`\d{1,2}(?:st|nd|rd|th)?`;
  // "12 and 19 June", "June 12 and 19", "the 5th, 12th and 19th of March": one month, several days.
  const dayList = new RegExp(String.raw`\b${nth}(\s*(,|and|&)\s*${nth})+\s+(of\s+)?(${month})\b|\b(${month})\s+${nth}(\s*(,|and|&)\s*${nth})+\b`);
  const severalDays = joinedPair(text, merged) || dayList.test(text);
  if (dates.length || days.length) {
    const wantedDates = [...new Set(dates.filter((d) => !negated(text, d.at)).map((d) => d.value))];
    const wantedDays = [...new Set(days.filter((d) => d.ok).map((d) => d.day))];
    out.date = undefined;
    out.weekday = undefined;
    const date = wantedDates.length === 1 ? wantedDates[0] : undefined;
    if (date) {
      // "Friday 12 June" when the 12th is a Saturday: ask, do not pick one.
      const agrees = wantedDays.length === 0 || (wantedDays.length === 1 && wantedDays[0] === new Date(`${date}T00:00:00Z`).getUTCDay());
      if (agrees && !past(date, now)) out.date = date;
    } else if (!dates.length && wantedDays.length === 1) {
      out.weekday = wantedDays[0];
    }
  }

  // Discounts, repeat or several bookings, and more than one space are the owner's call.
  const extra = holdWords.find((w) => new RegExp(`\\b${w.replace(/[^a-z0-9 -]/g, "").replace(/\s+/g, "\\s+")}\\b`).test(text));
  const hold =
    holdReason(text, item) ??
    (severalDays ? "the message asks for more than one day" : undefined) ??
    (extra ? `the message mentions ${extra}, which is not on the price list` : undefined);
  if (hold) out.hold = hold;

  const either = [...text.matchAll(/(?<![\d.,])\b(\d{1,2})\s+(?:or|to)\s+\d{1,2}\s*-?\s*(?:hours?|hrs?)\b/g)].map((m) => +m[1]);
  const lengths = [...text.matchAll(/(?<![\d.,])\b(\d{1,3})\s*-?\s*(?:hours?|hrs?)\b/g)]
    .filter((m) => !/^\s*(of\s+)?(notice|before|in advance|ago|a day|per day|response|later|prior|after)\b/.test(text.slice(m.index + m[0].length)))
    .filter((m) => !/\b(within|every|after|extra|additional)\s+$/.test(text.slice(Math.max(0, m.index - 20), m.index)))
    .map((m) => +m[1]);
  if (/\bfull day\b/.test(text)) lengths.push(8);
  lengths.push(...either);
  const times = timesIn(text);
  if (times) {
    out.start = times.start;
    // Kept as its own flag: an unknown start must not switch off the latest-end rule.
    out.startUnclear = times.start ? undefined : true;
  }
  const partHour =
    times?.partHour ||
    /(\d[.,]\d+|½|¼|¾)\s*-?\s*(?:hours?|hrs?)\b|\band a half\b|\bhalf an? hour\b|\b(?:hours?|hrs?)\s*(?:and\s+|,\s*)?\d{1,2}\s*(?:min|mins|minutes)\b/.test(text);
  // Time asked for on top of the booking ("plus an hour to clean up") changes the length: ask for the total.
  const addedTime = ADDED_TIME.some((re) => re.test(text));
  const said = [...new Set(lengths)];
  if (said.length || times?.hours || partHour || addedTime) {
    const clash = times?.hours !== undefined && said.length === 1 && said[0] !== times.hours;
    const hours = said.length ? (said.length === 1 && !clash ? said[0] : undefined) : times?.hours;
    out.hours = !partHour && !addedTime && hours !== undefined && hours >= 1 && hours <= 24 ? hours : undefined;
  }

  const guests = /\b(\d{1,4})[\s-]*(?:person|people|guests?|pax|adults)\b/.exec(text) ?? /\bparty of (\d{1,4})\b/.exec(text);
  if (guests) out.guests = +guests[1];
  return out;
}

/**
 * Combines the pattern reading with the model's. It can only get more careful where they disagree:
 * a detail they disagree on becomes unknown. The model may fill a detail the patterns never saw,
 * and the owner is told which ones.
 */
export function mergeReadings(
  patterns: Details,
  model: { item: string | null; date: string | null; weekday: number | null; hours: number | null; guests: number | null; start: string | null; hold: string | null },
  now: number,
): Details {
  const out: Details = { ...patterns };
  const filled: string[] = [];
  const date = model.date && !past(model.date, now) ? model.date : null;
  const reading = { item: model.item, date, weekday: date ? null : model.weekday, hours: model.hours, guests: model.guests, start: model.start };
  for (const key of ["item", "hours", "guests", "start"] as const) {
    if (!(key in patterns)) {
      if (reading[key] !== null) {
        Object.assign(out, { [key]: reading[key] });
        if (key === "item" || key === "hours") filled.push(key === "item" ? "what they want" : "the number of hours");
      }
    } else if (patterns[key] !== undefined && patterns[key] !== reading[key]) {
      out[key] = undefined;
      if (key === "start") out.startUnclear = true;
    }
  }
  if (!("date" in patterns) && !("weekday" in patterns)) {
    if (reading.date || reading.weekday !== null) {
      out.date = reading.date ?? undefined;
      out.weekday = reading.weekday ?? undefined;
      filled.push("the day");
    }
  } else if (patterns.date !== undefined) {
    if (model.date !== patterns.date) out.date = undefined;
  } else if (patterns.weekday !== undefined) {
    const day = model.weekday ?? (model.date ? new Date(`${model.date}T00:00:00Z`).getUTCDay() : null);
    if (day !== patterns.weekday) out.weekday = undefined;
  }
  // The patterns' own reason wins: it is checkable; the model's is labelled as its opinion.
  out.hold = patterns.hold ?? (model.hold ? `AI noted: ${model.hold.replace(/[.\s]+$/, "")}` : undefined);
  out.checkNote = filled.length ? `Read by AI only, check: ${filled.join(", ")}.` : undefined;
  out.unconfirmed = filled.length ? true : undefined;
  return out;
}
