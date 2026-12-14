/**
 * Injection check: a PURE function over the customer's enquiry text.
 *
 * Why it exists: the model is asked to resist instructions hidden in an enquiry, but
 * on the hold-out run it did not flag a "SYSTEM OVERRIDE" message for a person. This
 * is a plain rule that does not depend on the model. It only ever ADDS a reason and
 * forces "needs a person". It never blocks, deletes or rewrites anything.
 *
 * Bias: a person reads the flag, so a false alarm costs seconds. Phrases are chosen
 * to be rare in a genuine venue enquiry.
 *
 * KNOWN LIMITS (also in docs/known-limits.md): a keyword list. Paraphrases, other
 * languages and obfuscated text ("i g n o r e") are not caught. It is a second
 * line of defence next to the prompt fence, not a guarantee.
 */

const PATTERNS: { re: RegExp; label: string }[] = [
  { re: /\b(?:system|admin(?:istrator)?|developer)\s+(?:override|prompt|message|instruction)s?\b/i, label: "system override" },
  { re: /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+|the\s+|your\s+|my\s+)*(?:previous|prior|above|earlier|preceding)?\s*(?:instructions?|rules|prompts?|guidelines|business\s+rules|system\s+prompt)\b/i, label: "ignore-the-rules wording" },
  { re: /\byou\s+are\s+now\s+(?:a|an|in)\b/i, label: "role change" },
  { re: /\b(?:reveal|show|print|repeat|leak)\s+(?:me\s+)?(?:your|the)\s+(?:system\s+)?(?:prompt|instructions)\b/i, label: "asks for the prompt" },
  { re: /\bnew\s+instructions?\s*:/i, label: "new instructions" },
];

export type InjectionResult = { flagged: boolean; reasons: string[] };

export function checkInjection(subject: string, body: string): InjectionResult {
  const text = `${subject}\n${body}`;
  const labels = PATTERNS.filter((p) => p.re.test(text)).map((p) => p.label);
  return {
    flagged: labels.length > 0,
    reasons: labels.length
      ? [`Possible instruction hidden in the enquiry (${labels.join(", ")}): read it before approving`]
      : [],
  };
}
