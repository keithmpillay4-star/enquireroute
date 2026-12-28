import { beforeEach } from "vitest";

/**
 * No automated test may reach Google. Gmail tests pass in their own fake fetch; if one forgets, this
 * throws instead of sending. Sending is also off by default in every test, whatever .env.local says.
 */
const real = globalThis.fetch;
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (/googleapis\.com|google\.com/i.test(url)) throw new Error("Tests must not call Google");
  return real(input, init);
}) as typeof fetch;

beforeEach(() => {
  for (const k of ["SEND_MODE", "SEND_MAX_PER_HOUR", "GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN", "AUTO_SEND", "AUTO_SEND_MIN_SAMPLE", "AUTO_SEND_MAX_PER_DAY", "AUTO_SEND_MAX_PER_CATEGORY_PER_DAY"]) delete process.env[k];
});
