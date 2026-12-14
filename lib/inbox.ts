const TZ = "Africa/Johannesburg";
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const clock = new Intl.DateTimeFormat("en-ZA", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
const dayMonth = new Intl.DateTimeFormat("en-ZA", { timeZone: TZ, day: "2-digit", month: "short" });

/** "19:47" for a time today, "12 Dec" for any other day. Always Africa/Johannesburg. */
export function shortTime(ms: number, now: number = Date.now()): string {
  const d = new Date(ms);
  return dayKey.format(d) === dayKey.format(new Date(now)) ? clock.format(d) : dayMonth.format(d);
}

const GREETING = /^(hi|hello|hey|dear|good (morning|afternoon|evening))\b[^\n]{0,40}$/i;
const MAX = 160;

/**
 * One line of the enquiry for the in-tray: a short greeting line ("Hi there,") is dropped,
 * whitespace is collapsed and the rest is cut at 160 characters. Plain text only.
 */
export function snippetOf(body: string): string {
  const lines = body.replace(/\r/g, "").split("\n");
  const first = lines.findIndex((l) => l.trim() !== "");
  if (first >= 0 && GREETING.test(lines[first].trim()) && lines.slice(first + 1).some((l) => l.trim() !== "")) lines.splice(first, 1);
  const text = lines.join(" ").replace(/\s+/g, " ").trim();
  return text.length > MAX ? `${text.slice(0, MAX).trimEnd()}…` : text;
}

/** The current time, read in one place so components stay pure and tests can pass their own. */
export function nowMs(): number {
  return Date.now();
}
