import { describe, expect, it, vi } from "vitest";
import { GMAIL_SEND_SCOPE, gmailTransport, SEND_URL, TOKEN_URL } from "./gmail";
import { buildMessage, canReceiveMail, encodeHeader } from "./message";

const creds = { clientId: "CID", clientSecret: "CSECRET", refreshToken: "RTOKEN" };
const mail = { to: "a@example.com", subject: "Re: Hall", text: "Hello\nthere", threadId: "t1", inReplyTo: "<abc@mail.example.com>" };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const okToken = () => json(200, { access_token: "ATOKEN", scope: GMAIL_SEND_SCOPE });

/** Answers the token call and the send call in turn. */
function fake(token: () => Response | Promise<Response>, send: () => Response | Promise<Response> = () => json(200, { id: "m1" })) {
  return vi.fn(async (url: string | URL | Request) => (String(url) === TOKEN_URL ? token() : send()));
}
const run = (f: ReturnType<typeof fake>) => gmailTransport(creds, { fetch: f as unknown as typeof fetch }).send(mail);
const sendCalls = (f: ReturnType<typeof fake>) => f.mock.calls.filter((c) => String(c[0]) === SEND_URL).length;

describe("Gmail transport, against a fake HTTP client only", () => {
  it("sends one message to the address, in the thread, naming the customer's email", async () => {
    const f = fake(okToken);
    expect(await run(f)).toEqual({ result: "sent", messageId: "m1" });
    expect(f).toHaveBeenCalledTimes(2);
    const [url, init] = f.mock.calls[1] as unknown as [string, RequestInit];
    expect(url).toBe(SEND_URL);
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer ATOKEN");
    const body = JSON.parse(String(init.body)) as { raw: string; threadId: string };
    expect(body.threadId).toBe("t1");
    const raw = Buffer.from(body.raw, "base64url").toString();
    expect(raw).toContain("To: a@example.com\r\n");
    expect(raw).toContain("Subject: Re: Hall\r\n");
    expect(raw).toContain("In-Reply-To: <abc@mail.example.com>\r\nReferences: <abc@mail.example.com>\r\n");
    expect(raw).not.toMatch(/^(cc|bcc|from):/im);
    expect(Buffer.from(raw.split("\r\n\r\n")[1], "base64").toString()).toBe("Hello\r\nthere");
  });

  it("a refused or unreachable sign-in is a certain failure and the message is never handed over", async () => {
    for (const [token, code] of [
      [() => json(400, { error: "invalid_grant" }), "sign_in"],
      [() => json(200, {}), "sign_in"],
      [() => json(503, {}), "sign_in_unreachable"],
      [() => Promise.reject(new Error("down")), "sign_in_unreachable"],
    ] as const) {
      const f = fake(token);
      expect(await run(f)).toEqual({ result: "failed", code });
      expect(sendCalls(f)).toBe(0);
    }
  });

  it("asks again whether to send after signing in, and hands nothing over when the answer is no", async () => {
    const f = fake(okToken);
    const stillWanted = vi.fn(() => false);
    expect(await gmailTransport(creds, { fetch: f as unknown as typeof fetch }).send(mail, stillWanted)).toEqual({ result: "failed", code: "paused" });
    expect([stillWanted.mock.calls.length, sendCalls(f)]).toEqual([1, 0]);
  });

  it("refuses a token that can do more than, or something other than, gmail.send", async () => {
    for (const scope of ["https://mail.google.com/", `${GMAIL_SEND_SCOPE} https://www.googleapis.com/auth/gmail.readonly`]) {
      const f = fake(() => json(200, { access_token: "A", scope }));
      expect(await run(f)).toEqual({ result: "failed", code: "wrong_scope" });
      expect(sendCalls(f)).toBe(0);
    }
  });

  it("a 4xx from Gmail is a certain failure", async () => {
    for (const [status, code] of [[400, "rejected"], [401, "sign_in"], [403, "not_allowed"], [404, "thread_not_found"], [429, "gmail_limit"]] as const) {
      expect(await run(fake(okToken, () => json(status, {})))).toEqual({ result: "failed", code });
    }
  });

  it("no clear answer after handing the message over is unknown, never sent and never failed", async () => {
    expect(await run(fake(okToken, () => Promise.reject(new Error("reset"))))).toEqual({ result: "unknown", code: "no_answer" });
    expect(await run(fake(okToken, () => json(500, {})))).toEqual({ result: "unknown", code: "gmail_error" });
    expect(await run(fake(okToken, () => json(200, {})))).toEqual({ result: "unknown", code: "no_message_id" });
    expect(await run(fake(okToken, () => new Response("<html>")))).toEqual({ result: "unknown", code: "no_message_id" });
  });

  it("the test setup blocks a real call to Google", () => {
    expect(() => fetch(SEND_URL)).toThrow(/must not call Google/);
  });
});

describe("the message", () => {
  it("a subject can never add a header", () => {
    const head = buildMessage({ ...mail, subject: "Hi\r\nBcc: x@example.com" }).split("\r\n\r\n")[0];
    expect(head).toContain("Subject: Hi Bcc: x@example.com");
    expect(head).not.toMatch(/^bcc:/im);
  });

  it("encodes other scripts so they read back the same, in words of 75 characters or less", () => {
    const s = "Re: Prys vir Sêr Café 日本語 ".repeat(6).trim();
    const words = encodeHeader(s).split("\r\n ");
    expect(words.every((w) => w.length <= 75)).toBe(true);
    expect(words.map((w) => Buffer.from(w.slice(10, -2), "base64").toString()).join("")).toBe(s);
  });

  it("refuses more than one address, line breaks and stand-in addresses", () => {
    for (const to of ["a@example.com, b@example.com", "a@example.com\r\nBcc: b@example.com", "unknown-sender@example.invalid", ""]) {
      expect(canReceiveMail(to)).toBe(false);
      expect(() => buildMessage({ ...mail, to })).toThrow();
    }
  });

  it("leaves out a malformed Message-ID", () => {
    expect(buildMessage({ ...mail, inReplyTo: "<a@b>\r\nBcc: x@example.com" })).not.toMatch(/In-Reply-To|Bcc/);
  });
});
