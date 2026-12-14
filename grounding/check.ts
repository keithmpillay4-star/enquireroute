/**
 * Grounding check: a PURE function (no I/O, no network).
 *
 * It sees only the draft and business.md, never the customer's enquiry. That is
 * deliberate: the only values that can pass are values that appear in
 * business.md, so a draft cannot pass by echoing numbers the customer wrote
 * (for example a customer-supplied price, date or guest count). If the draft
 * repeats a customer's figure, it is flagged and a human decides.
 *
 * Numbers are compared as whole normalised tokens with a kind prefix
 * (money/num/date/time/pct), never as substrings. So "2" does not pass because
 * "R250" exists, and "250 guests" (num) does not pass because "R250" (money)
 * exists.
 *
 * Three kinds of check:
 *  1. values (prices, dates, times, numbers) must appear in business.md;
 *  2. "always flag" words (money promises, booking claims, discounts) are flagged
 *     whatever business.md says, because a person should answer those;
 *  3. "we will" / "promise" are excused only if a business.md sentence says much
 *     the same thing.
 *
 * Bias: when unsure, flag.
 *
 * KNOWN LIMITS (also in docs/known-limits.md). A person reviews every draft.
 *  - Paraphrased promises are not caught ("you won't pay a cent", "won't be charged").
 *  - Contradicting facts are not caught ("we accept cards": no number, no listed word).
 *  - A value matches by value, not meaning: R1,200 passes even if it is quoted for
 *    the wrong thing. The item-word check only catches the obvious cases.
 *  - Small bare numbers (2, 8, 10) are weak evidence: they appear in business.md
 *    for unrelated reasons, so a draft using them can pass by accident.
 *  - The check is blind to the enquiry, so a draft that repeats the customer's
 *    own date or price is flagged even when it is harmless.
 *  - The prompt fence around enquiry text is a defence, not a guarantee.
 *  - "R250 120 chairs" can still read as one amount (a space is a thousands separator).
 */

export type GroundingResult = { ok: boolean; reasons: string[] };

export type GroundingOptions = {
  factsAnswerQuestion?: boolean;
  /** Item words for the price-item rule. Default: the sample venue's list (hall, courtyard, hour, deposit, fee). */
  itemWords?: readonly string[];
  /** Words near which any price is flagged. Default: sunday and public holiday (the sample venue lists none). */
  unlistedPriceWords?: readonly string[];
  /** Extra words always flagged for a person, on top of ALWAYS_FLAG. */
  extraFlagWords?: readonly string[];
};

type Kind = "money" | "num" | "date" | "time" | "pct";
type Found = { kind: Kind; key: string; raw: string };

/** Longest piece of draft text we copy into a reason (keeps phone numbers etc. out). */
const MAX_RAW = 40;

const MONTHS = [
  "jan", "feb", "mar", "apr", "may", "jun",
  "jul", "aug", "sep", "oct", "nov", "dec",
];
const MONTH_RE =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

const ONES: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90,
};
const WORD_ALT = `(?:${Object.keys(ONES).join("|")}|hundred|thousand)`;
const WORD_SEQ_RE = new RegExp(
  `\\b(?:a[\\s-]+(?=(?:hundred|thousand)\\b))?${WORD_ALT}(?:(?:(?<=\\b(?:hundred|thousand))[\\s-]+and)?[\\s-]+${WORD_ALT})*\\b`,
  "gi",
);

// "first of June", "twenty-first June": ordinal words first..thirty-first, only
// when a month follows (so "first class" is left alone).
const ORDINAL_WORDS = [
  "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth",
  "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth",
  "eighteenth", "nineteenth", "twentieth",
  "twenty-first", "twenty-second", "twenty-third", "twenty-fourth", "twenty-fifth", "twenty-sixth",
  "twenty-seventh", "twenty-eighth", "twenty-ninth", "thirtieth", "thirty-first",
];
const ORDINAL_RE = new RegExp(
  `\\b(${[...ORDINAL_WORDS].sort((a, b) => b.length - a.length).map((w) => w.replace("-", "[\\s-]")).join("|")})\\s+(?=(?:of\\s+)?${MONTH_RE}\\b)`,
  "gi",
);

// One amount. Thousands groups use ONE separator (a space or a comma, repeated
// through a backreference), then an optional decimal part with a dot or a comma
// ("R1200,00"). `sepGroup` is the number of the separator's capture group in
// the regex it is pasted into (it comes right after the amount's own outer group).
const amt = (sepGroup: number) =>
  "(?:\\d{1,3}([ ,])\\d{3}(?:\\" + sepGroup + "\\d{3})*|\\d+)(?:[.,]\\d{1,2})?(?!\\d)";

function blank(s: string): string {
  return " ".repeat(s.length);
}

function canonNumber(raw: string): string {
  let t = raw.replace(/\s/g, "");
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
  else if (/^\d+,\d{1,2}$/.test(t)) t = t.replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) ? String(n) : raw;
}

function pad2(n: number | string): string {
  return String(n).padStart(2, "0");
}

function monthNum(name: string): number {
  return MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
}

function year4(y: string | undefined): string | undefined {
  if (!y) return undefined;
  return y.length === 2 ? `20${y}` : y;
}

function dateKey(y: string | undefined, m: number, d: number): string {
  return `${y ?? "-"}-${pad2(m)}-${pad2(d)}`;
}

function wordsToNumber(words: string[]): number {
  let total = 0;
  let cur = 0;
  for (const w of words) {
    if (w === "hundred") cur = (cur || 1) * 100;
    else if (w === "thousand") {
      total += (cur || 1) * 1000;
      cur = 0;
    } else if (w in ONES) cur += ONES[w];
  }
  return total + cur;
}

/** Currency symbols and codes that are NOT rand. Their key carries the currency so R1,200 never matches $1,200. */
function foreign(sym: string): string {
  const t = sym.toLowerCase();
  if (t === "$" || t === "usd" || t.startsWith("dollar")) return "USD";
  if (t === "€" || t === "eur" || t.startsWith("euro")) return "EUR";
  return "GBP";
}

/** Pull every checkable value out of a text, normalised to a canonical key. */
export function extractValues(text: string): Found[] {
  const found: Found[] = [];
  const add = (kind: Kind, key: string, raw: string) =>
    found.push({
      kind,
      key,
      raw: raw.replace(/\s+/g, " ").trim().replace(/[.,;:]+$/, "").slice(0, MAX_RAW),
    });

  let s = text
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, blank) // emails
    .replace(/\bhttps?:\/\/\S+|\bwww\.\S+/gi, blank); // urls

  // Ordinal words before a month become digits ("twelfth of June" -> "12 of June").
  s = s.replace(ORDINAL_RE, (_m, w: string) => {
    const i = ORDINAL_WORDS.indexOf(w.toLowerCase().replace(/\s/g, "-"));
    return `${i + 1} `;
  });

  // Number words -> digits first, so "fifty percent" and "two hundred rand"
  // flow through the same passes as digits. A lone "one" is left alone
  // ("one of our", "one working day") because it is mostly a pronoun.
  s = s.replace(WORD_SEQ_RE, (m) => {
    const words = m.toLowerCase().split(/[\s-]+/).filter((w) => w !== "and" && w !== "a");
    if (words.length === 1 && words[0] === "one") return m;
    return String(wordsToNumber(words));
  });

  const pass = (re: RegExp, fn: (m: RegExpExecArray) => string | null) => {
    s = s.replace(re, (...args) => {
      const m = args.slice(0, -2) as unknown as RegExpExecArray;
      // rebuild groups array shape: [full, ...groups]
      const out = fn(m);
      return out === null ? m[0] : blank(m[0]);
    });
  };

  // ISO dates
  pass(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g, (m) => {
    const mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    add("date", dateKey(m[1], mo, d), m[0]);
    return "";
  });

  // 12 June, 12th of June 2027
  pass(
    new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_RE})\\b\\.?(?:,?\\s+(\\d{4})(?!\\d))?`, "gi"),
    (m) => {
      const d = +m[1];
      if (d < 1 || d > 31) return null;
      add("date", dateKey(m[3], monthNum(m[2]), d), m[0]);
      return "";
    },
  );

  // June 12, June 12th 2027
  pass(
    new RegExp(`\\b(${MONTH_RE})\\b\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)(?:,?\\s+(\\d{4})(?!\\d))?`, "gi"),
    (m) => {
      const d = +m[2];
      if (d < 1 || d > 31) return null;
      add("date", dateKey(m[3], monthNum(m[1]), d), m[0]);
      return "";
    },
  );

  // June 2027
  pass(new RegExp(`\\b(${MONTH_RE})\\b\\.?,?\\s+(\\d{4})(?!\\d)`, "gi"), (m) => {
    add("date", `${m[2]}-${pad2(monthNum(m[1]))}`, m[0]);
    return "";
  });

  // 12/06 or 12/06/2027 (day first, South African style)
  pass(/(?<![\d/])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![\d/])/g, (m) => {
    let d = +m[1], mo = +m[2];
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    add("date", dateKey(year4(m[3]), mo, d), m[0]);
    return "";
  });

  // 12.06.2027 (day first, dots)
  pass(/(?<![\d.])(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})(?![\d])/g, (m) => {
    const d = +m[1], mo = +m[2];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    add("date", dateKey(year4(m[3]), mo, d), m[0]);
    return "";
  });

  // Times: 9am, 9:30 pm, 9.30am
  pass(/(?<![\d:.])(\d{1,2})(?:[:h.](\d{2}))?\s?([ap])\.?m\.?(?![a-z])/gi, (m) => {
    let h = +m[1];
    const min = m[2] ? +m[2] : 0;
    if (h < 1 || h > 12 || min > 59) return null;
    if (h === 12) h = 0;
    if (m[3].toLowerCase() === "p") h += 12;
    add("time", `${pad2(h)}:${pad2(min)}`, m[0]);
    return "";
  });

  // Times: 09:00, 17h00
  pass(/(?<![\d:.])(\d{1,2})[:h](\d{2})(?!\d)/gi, (m) => {
    const h = +m[1], min = +m[2];
    if (h > 24 || min > 59) return null;
    add("time", `${pad2(h)}:${pad2(min)}`, m[0]);
    return "";
  });

  // 9 o'clock
  pass(/(?<!\d)(\d{1,2})\s?o['’]?clock\b/gi, (m) => {
    const h = +m[1];
    if (h > 24) return null;
    add("time", `${pad2(h)}:00`, m[0]);
    return "";
  });

  // noon and midnight
  pass(/\b(noon|midnight)\b/gi, (m) => {
    add("time", m[1].toLowerCase() === "noon" ? "12:00" : "00:00", m[0]);
    return "";
  });

  // Percentages
  pass(/(?<![\d.])(\d+(?:\.\d+)?)\s?(?:%|percent\b|per\s?cent\b)/gi, (m) => {
    add("pct", canonNumber(m[1]), m[0]);
    return "";
  });

  // Money in other currencies: $1,200  EUR 50  100 USD  20 dollars. Key carries the currency.
  pass(new RegExp(String.raw`([$€£]|\b(?:USD|EUR|GBP)\b)\s?(${amt(3)})`, "gi"), (m) => {
    add("money", `${foreign(m[1])}:${canonNumber(m[2])}`, m[0]);
    return "";
  });
  pass(new RegExp(String.raw`(?<![\d.,])(${amt(2)})\s?(USD|EUR|GBP|dollars?|euros?)\b`, "gi"), (m) => {
    add("money", `${foreign(m[3])}:${canonNumber(m[1])}`, m[0]);
    return "";
  });

  // Money with a k multiplier: R4.8k, R1.2k -> 4800, 1200
  pass(/(?<![A-Za-z])(?:ZAR|R)\s?(\d+(?:\.\d+)?)\s?k\b/gi, (m) => {
    add("money", String(Math.round(Number(m[1]) * 1000)), m[0]);
    return "";
  });

  // Money: R1,200  R 1 200  R1200.50  R1200,00  ZAR 1200
  pass(new RegExp(String.raw`(?<![A-Za-z])(?:ZAR|R)\s?(${amt(2)})`, "gi"), (m) => {
    add("money", canonNumber(m[1]), m[0]);
    return "";
  });
  // Money: 1200 rand, 1,200 ZAR
  pass(new RegExp(String.raw`(?<![\d.,])(${amt(2)})\s?(?:rands?|ZAR)\b`, "gi"), (m) => {
    add("money", canonNumber(m[1]), m[0]);
    return "";
  });

  // Plain numbers (including 1,200 and 3.5)
  pass(/(?<![\d.])(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?!\d)/g, (m) => {
    add("num", canonNumber(m[0]), m[0]);
    return "";
  });

  return found;
}

const LABEL: Record<Kind, string> = {
  money: "Price",
  num: "Number",
  date: "Date",
  time: "Time",
  pct: "Percentage",
};

/**
 * Words that are ALWAYS flagged, whatever business.md says. A person should
 * answer anything about money promises, discounts, bookings or availability, so
 * even a correct recital of the policy is flagged. That is accepted.
 * "feel free" is ordinary politeness, not the word "free".
 */
export const ALWAYS_FLAG: ReadonlyArray<{ label: string; re: RegExp; reason: (hit: string) => string }> = [
  {
    label: "booking",
    re: /\b(confirmed|reserved|booked|available|availability|held|secured|pencilled|penciled)\b/i,
    reason: (h) => `Availability or booking claim: '${h.toLowerCase()}'`,
  },
  {
    label: "money",
    re: /\b(refund(?:s|ed|ing|able)?|(?<!feel )free|discounts?|discounted|waive[sd]?|waiver|guarantee[ds]?|guaranteeing|money[- ]back|cash ?back|complimentary|on the house|no (?:extra |additional )?(?:charge|cost|fee)s?|at no cost|without charge)\b/i,
    reason: (h) => `Money promise wording: '${h.toLowerCase()}'`,
  },
  {
    label: "discount",
    re: /(?:%|\bper\s?cent|\bpercent)\s+off\b|\boff (?:the|your)\b|\breduc\w*|\bcheaper\b|\bless than\b|\bbest price\b|\bprice match\b|\blowest price\b/i,
    reason: (h) => `Discount or price-cut wording: '${h.toLowerCase()}'`,
  },
  {
    label: "fraction",
    re: /\b(half|quarter|double)\b/i,
    reason: (h) => `Fraction or multiplier wording: '${h.toLowerCase()}'`,
  },
  {
    label: "certainty",
    re: /\b100\s?%|\bhundred percent\b|\brest assured\b|\bwithout fail\b|\bno problem at all\b|\bdefinitely\b/i,
    reason: (h) => `Certainty wording: '${h.toLowerCase().trim()}'`,
  },
];

/**
 * Phrases that may pass if business.md has a sentence saying much the same thing.
 * "our team will check and reply" is the approved wording and matches neither.
 */
export const PROMISE_PHRASES: ReadonlyArray<{ label: string; draft: RegExp; business: RegExp }> = [
  { label: "we will", draft: /\bwe will\b|\bwe['’]ll\b/i, business: /\bwe will\b|\bwe['’]ll\b/i },
  { label: "promise", draft: /\bpromis(?:e|es|ed|ing)\b/i, business: /\bpromis/i },
];

const STOPWORDS = new Set(
  ("the and for you your our are was were will with that this have has had not but from they them their its " +
    "can any all out about would could should within into than then also been being may too very just more some such")
    .split(" "),
);

function sentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|[\n|]+/).map((x) => x.trim()).filter(Boolean);
}

function stems(sentence: string, promiseRes: RegExp[]): Set<string> {
  let t = sentence.toLowerCase();
  for (const re of promiseRes) t = t.replace(new RegExp(re.source, "gi"), " ");
  const out = new Set<string>();
  for (const w of t.match(/[a-z]{3,}/g) ?? []) {
    if (!STOPWORDS.has(w)) out.add(w.slice(0, 4));
  }
  return out;
}

/** Each always-flag group adds one reason per distinct matched word. */
function checkAlwaysFlag(draft: string, reasons: string[]): void {
  for (const g of ALWAYS_FLAG) {
    const seen = new Set<string>();
    const re = new RegExp(g.re.source, "gi");
    for (const m of draft.matchAll(re)) {
      const hit = m[0].trim().slice(0, MAX_RAW);
      const k = hit.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      reasons.push(g.reason(hit));
    }
  }
}

/**
 * Promise rule for "we will" and "promise": OK only if
 *  1. the draft sentence has at least 3 content words (a short sentence has too
 *     little to compare), AND
 *  2. a business.md sentence containing the same phrase shares at least half of
 *     the draft sentence's content words.
 *
 * KNOWN LIMIT: this is lexical. A draft that reuses a business.md sentence but
 * drops a condition can still overstate it.
 */
function checkPromises(draft: string, businessMd: string, reasons: string[]): void {
  const bizSentences = sentences(businessMd);
  const draftSentences = sentences(draft);
  const flagged = new Set<string>();
  for (const p of PROMISE_PHRASES) {
    for (const ds of draftSentences) {
      if (!p.draft.test(ds)) continue;
      const bizHits = bizSentences.filter((b) => p.business.test(b));
      let ok = false;
      const d = stems(ds, [p.draft]);
      if (bizHits.length > 0 && d.size >= 3) {
        ok = bizHits.some((b) => {
          const bs = stems(b, [p.business]);
          let shared = 0;
          for (const w of d) if (bs.has(w)) shared++;
          return shared / d.size >= 0.5;
        });
      }
      if (!ok && !flagged.has(p.label)) {
        flagged.add(p.label);
        reasons.push(`Promise wording "${p.label}" is not backed by the business facts`);
      }
    }
  }
}

const SAMPLE_ITEM_WORDS = ["hall", "courtyard", "hour", "deposit", "fee"];
const SAMPLE_UNLISTED_PRICE_WORDS = ["sunday", "public holiday"];

const escapeRe = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function itemWords(text: string, list: readonly string[]): Set<string> {
  const t = text.toLowerCase();
  return new Set(list.filter((w) => new RegExp(`\\b${escapeRe(w)}`).test(t)));
}

/**
 * A price that IS in business.md must also be used for the same kind of item:
 * the draft sentence and a business.md line holding that price must share at
 * least one item word (hall, courtyard, hour, deposit, fee). If the draft
 * sentence has no item word we cannot tell, so it passes (a known limit).
 */
function checkPriceItems(draft: string, businessLines: string[], reasons: string[], list: readonly string[]): void {
  const lineValues = businessLines.map((l) => ({
    words: itemWords(l, list),
    keys: new Set(extractValues(l).filter((v) => v.kind === "money").map((v) => v.key)),
  }));
  for (const sentence of sentences(draft)) {
    const words = itemWords(sentence, list);
    if (words.size === 0) continue;
    for (const v of extractValues(sentence)) {
      if (v.kind !== "money") continue;
      const lines = lineValues.filter((l) => l.keys.has(v.key));
      if (lines.length === 0) continue; // unknown price: already flagged elsewhere
      const shares = lines.some((l) => [...words].some((w) => l.words.has(w)));
      if (!shares) reasons.push(`Price ${v.raw} is not listed for this item in the business facts`);
    }
  }
}

/** The business lists no price for these words (for the sample venue: Sunday, public holiday), so any price near them is flagged. */
function checkUnlistedPrice(draft: string, words: readonly string[], reasons: string[]): void {
  if (words.length === 0) return;
  const re = new RegExp(`\\b(?:${words.map(escapeRe).join("|")})s?\\b`, "i");
  for (const sentence of sentences(draft)) {
    const hit = re.exec(sentence);
    if (!hit) continue;
    if (extractValues(sentence).some((v) => v.kind === "money")) {
      reasons.push(`Price given near "${hit[0].toLowerCase()}" (the business facts list none)`);
      return;
    }
  }
}

/** Words this business added to the always-flag list: one reason per distinct word found. */
function checkExtraFlags(draft: string, words: readonly string[], reasons: string[]): void {
  for (const w of words) {
    if (new RegExp(`\\b${escapeRe(w)}\\b`, "i").test(draft)) {
      reasons.push(`Wording "${w}" is on this business's always-check list`);
    }
  }
}

export function checkGrounding(
  draft: string,
  businessMd: string,
  opts?: GroundingOptions,
): GroundingResult {
  const reasons: string[] = [];

  // Numbered list markers ("1. ", "2. ") are layout, not facts.
  const facts = businessMd.replace(/^\s*\d+\.\s/gm, "");
  const known = new Set(extractValues(facts).map((v) => `${v.kind}:${v.key}`));
  const seen = new Set<string>();
  for (const v of extractValues(draft)) {
    const id = `${v.kind}:${v.key}`;
    if (known.has(id) || seen.has(id)) continue;
    seen.add(id);
    reasons.push(`${LABEL[v.kind]} ${v.raw} is not in the business facts`);
  }

  checkPriceItems(draft, facts.split("\n"), reasons, opts?.itemWords ?? SAMPLE_ITEM_WORDS);
  checkUnlistedPrice(draft, opts?.unlistedPriceWords ?? SAMPLE_UNLISTED_PRICE_WORDS, reasons);
  checkAlwaysFlag(draft, reasons);
  checkExtraFlags(draft, opts?.extraFlagWords ?? [], reasons);
  checkPromises(draft, facts, reasons);

  if (opts?.factsAnswerQuestion === false) {
    reasons.push("The business facts do not answer this question");
  }

  return { ok: reasons.length === 0, reasons };
}
