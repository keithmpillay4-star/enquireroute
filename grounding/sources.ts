/**
 * Source check: a PURE function. The model must name the knowledge entry behind every sentence that
 * states a fact. This checks that, without trusting the model:
 *  1. every sentence of the draft is either plain courtesy or has a source;
 *  2. every named entry exists, and was one the model was given;
 *  3. every price, number, date, time and percentage in the sentence is in an entry it names;
 *  4. days go with their own times: "Saturday 08:00" fails if that entry line is about weekdays;
 *  5. the sentence shares most of its content words with those entries, and does not drop a "not" or "only".
 *
 * It adds to grounding/check.ts and never replaces it. Bias: when unsure, flag.
 * KNOWN LIMIT: it compares words and values, not meaning. A misleading sentence built from the right
 * words can pass, which is why a second AI check and a person's sample come after it.
 */
import type { Claim } from "../ai/schema";
import type { Entry } from "../lib/knowledge";
import { extractValues } from "./check";

export type SourceResult = { reasons: string[]; sources: { sentence: string; ids: string[] }[] };

const plain = (s: string) => s.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Draft text in sentences. A line break also ends one. */
export function draftSentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
}

/**
 * The only sentences that need no source. Closed patterns: a loose one would let a claim ride along
 * inside a polite sentence ("Thank you for your message, parking is free").
 */
const TOPIC = "(?: about (?:our|your|the) (?:opening hours|opening times|hours|location|address|delivery|delivery area|prices|booking|venue|shop|visit))?";
const THANKS = `(?:thank you|thanks)(?: (?:so much|very much|again))?(?: for (?:(?:your|the) (?:enquiry|inquiry|question|questions|message|email|mail|interest|note|request|query)${TOPIC}|getting in touch|contacting us|writing|writing to us|asking|reaching out|letting us know))?`;
const HELLO = String.raw`(?:hi|hello|dear|good (?:day|morning|afternoon|evening))(?: (?:sir or madam|\p{L}{1,20}))?`;
const COURTESY = [
  new RegExp(`^${HELLO}$`, "u"),
  new RegExp(`^(?:${HELLO} )?${THANKS}$`, "u"),
  new RegExp(`^(?:(?:${HELLO} )?${THANKS} )?(?:our team|we) will check(?: (?:this|that|and|it|for you))* (?:and )?(?:reply|get back)(?: to you)?(?: (?:soon|shortly|as soon as possible))?$`, "u"),
  /^(?:please )?(?:feel free to |do )?(?:let us know|get in touch|reach out|contact us|reply to this email)(?: if you (?:have|need|would like)(?: any| more| further| other| anything| something| else| help| questions?| information| to know| to ask)+)?$/,
  /^(?:we hope this helps|we look forward to hearing from you|have a (?:good|lovely|great) day)$/,
];
const CLOSING = ["kind", "best", "warm", "regards", "yours", "sincerely", "faithfully", "the", "team"];

/** `signOff` is the business's own closing line. A closing may use its words and the usual ones, nothing else. */
function isCourtesy(sentence: string, signOff: Set<string>): boolean {
  const s = plain(sentence);
  if (/\d/.test(s)) return false;
  return COURTESY.some((re) => re.test(s)) || s.split(" ").every((w) => signOff.has(w));
}

const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DAY = "(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:days?)?";
const DAY_SPAN = new RegExp(String.raw`\b(${DAY})\b(?:\s*(?:to|-|–|until|till|through)\s*\b(${DAY})\b)?|\b(weekdays?)\b|\b(weekends?)\b|\b(public holidays?)\b|\b(every ?day|daily|(?:seven|7) days a week)\b`, "gi");
const HOLIDAY = 7;

type Part = { days: Set<number> } | { values: string[] };

/** A text as alternating runs of days and values, in order. */
function parts(text: string): Part[] {
  const out: Part[] = [];
  const values = (s: string) => {
    const v = extractValues(s).map((x) => `${x.kind}:${x.key}`);
    if (v.length) out.push({ values: v });
  };
  let at = 0;
  for (const m of text.matchAll(DAY_SPAN)) {
    values(text.slice(at, m.index));
    at = m.index + m[0].length;
    let days: number[];
    if (m[1]) {
      const from = DAY_NAMES.indexOf(m[1].slice(0, 3).toLowerCase());
      const to = m[2] ? DAY_NAMES.indexOf(m[2].slice(0, 3).toLowerCase()) : from;
      days = Array.from({ length: ((to - from + 7) % 7) + 1 }, (_, i) => (from + i) % 7);
    } else days = m[3] ? [1, 2, 3, 4, 5] : m[4] ? [0, 6] : m[5] ? [HOLIDAY] : [0, 1, 2, 3, 4, 5, 6];
    const last = out.at(-1);
    if (last && "days" in last) days.forEach((d) => last.days.add(d));
    else out.push({ days: new Set(days) });
  }
  values(text.slice(at));
  return out;
}

/** Runs joined in pairs, starting with whichever kind comes first, so each day keeps its own times. */
function groups(text: string): { days: Set<number>; values: string[] }[] {
  const p = parts(text);
  const out = [];
  for (let i = 0; i < p.length; i += 2) {
    const pair = p.slice(i, i + 2);
    out.push({
      days: new Set(pair.flatMap((x) => ("days" in x ? [...x.days] : []))),
      values: pair.flatMap((x) => ("values" in x ? x.values : [])),
    });
  }
  return out;
}

const entryLines = (e: Entry) => e.text.split(/(?<=[.;!?])\s+/).filter((l) => l.trim());

const STOP = new Set("the and for you your our are was were will with that this have has had but from they them their its can any all out about would could should what when where which who does did yes there here also please per each".split(" "));
function words(s: string): Set<string> {
  return new Set((plain(s).match(/\p{L}{3,}/gu) ?? []).filter((w) => !STOP.has(w)).map((w) => w.slice(0, 4)));
}
const NEGATIVE = /\b(?:not|no|never|only|except|unless|without|closed|cannot|excluding|excluded|until|before|after|at least|at most)\b|n['’]t\b/i;
const RELATIVE = /\b(?:today|tomorrow|tonight|yesterday|right now|currently|this (?:week|weekend|month|morning|afternoon|evening)|next (?:week|weekend|month|\w+day))\b/i;

const short = (s: string) => (s.length > 60 ? `${s.slice(0, 57)}...` : s);

export function checkSources(draft: string, claims: readonly Claim[], given: readonly Entry[], signOff = ""): SourceResult {
  const byId = new Map(given.map((e) => [e.id, e]));
  const closing = new Set([...CLOSING, ...plain(signOff).split(" ")]);
  const reasons = new Set<string>();
  const sources: SourceResult["sources"] = [];
  const cited = new Map(claims.map((c) => [plain(c.sentence), c]));
  const wholeDraft = ` ${plain(draft)} `;
  for (const c of claims) if (plain(c.sentence) && !wholeDraft.includes(` ${plain(c.sentence)} `)) reasons.add("A source was given for words that are not in the draft");

  for (const sentence of draftSentences(draft)) {
    if (isCourtesy(sentence, closing)) continue;
    const claim = cited.get(plain(sentence));
    const ids = [...new Set((claim?.entry_ids ?? []).map((i) => i.trim().replace(/^\[|\]$/g, "").toLowerCase()))];
    if (ids.length === 0) {
      reasons.add(`No source given for: "${short(sentence)}"`);
      continue;
    }
    const entries = ids.flatMap((i) => byId.get(i) ?? []);
    if (entries.length < ids.length) {
      reasons.add(`A source that does not exist was given for: "${short(sentence)}"`);
      continue;
    }
    sources.push({ sentence, ids });

    const known = new Set(entries.flatMap((e) => extractValues(`${e.section}. ${e.text}`).map((v) => `${v.kind}:${v.key}`)));
    for (const v of extractValues(sentence)) {
      if (!known.has(`${v.kind}:${v.key}`)) reasons.add(`${v.raw} is not in the source given for it`);
    }
    const lines = entries.flatMap(entryLines);
    const lineFacts = lines.map((l) => ({ days: new Set(parts(l).flatMap((p) => ("days" in p ? [...p.days] : []))), values: new Set(extractValues(l).map((v) => `${v.kind}:${v.key}`)) }));
    for (const g of groups(sentence)) {
      if (g.days.size === 0) continue;
      const ok = lineFacts.some((l) => [...g.days].every((d) => l.days.has(d)) && g.values.every((v) => l.values.has(v)));
      if (!ok) reasons.add(`The days and times do not match the source: "${short(sentence)}"`);
    }
    if (RELATIVE.test(sentence)) reasons.add(`Uses a day like "tomorrow", which the facts cannot confirm: "${short(sentence)}"`);

    const w = words(sentence);
    const overlap = (text: string) => {
      const t = words(text);
      return [...w].filter((x) => t.has(x)).length;
    };
    if (w.size === 0 || overlap(entries.map((e) => `${e.section} ${e.text}`).join(" ")) / w.size < 0.5) {
      reasons.add(`The source given does not clearly say this: "${short(sentence)}"`);
    }
    const best = lines.map((l) => ({ l, n: overlap(l) })).sort((a, b) => b.n - a.n)[0];
    if (best && best.n > 0 && NEGATIVE.test(best.l) !== NEGATIVE.test(sentence)) {
      reasons.add(`The source has a condition ("not", "only", "closed") that the draft handles differently: "${short(sentence)}"`);
    }
  }
  return { reasons: [...reasons], sources };
}
