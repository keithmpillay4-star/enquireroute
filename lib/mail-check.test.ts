import { describe, expect, it } from "vitest";
import { MAIL_HEADERS, mailHeadersSchema, mailProblems, type MailFacts } from "./mail-check";

const AUTH = "Authentication-Results: mx.google.com;\r\n       dkim=pass header.i=@example.com header.s=s1;\r\n       spf=pass smtp.mailfrom=a@example.com;\r\n       dmarc=pass (p=NONE sp=NONE dis=NONE) header.from=example.com";
const ok: MailFacts = { sender: "Lerato@Example.com", subject: "Hours", body: "When do you open?", source_id: "1", thread_id: "2", message_id: "<3@x>", headers: { "authentication-results": AUTH, "return-path": "Return-Path: <a@example.com>", "content-type": "Content-Type: multipart/alternative; boundary=x", "auto-submitted": "Auto-Submitted: no", "reply-to": "Reply-To: Lerato <lerato@example.com>" } };
const problems = (over: Partial<MailFacts> = {}, headers: MailFacts["headers"] = {}) => mailProblems({ ...ok, ...over, headers: { ...ok.headers, ...headers } }).join();

describe("mail checks", () => {
  it("a normal first email from a verified person passes", () => {
    expect(problems()).toBe("");
  });

  it("without mail ids or headers the address is unverified, as for a web form", () => {
    expect(mailProblems({ sender: "a@example.com", subject: "Hi", body: "b" })).toEqual(["The sender's address is not verified"]);
    for (const k of ["source_id", "thread_id", "message_id"] as const) expect(problems({ [k]: undefined }), k).toContain("not verified");
  });

  it("needs Google's own DMARC pass for exactly this domain", () => {
    for (const a of [
      "", "mx.google.com; spf=pass", "mx.google.com; dmarc=fail header.from=example.com", "mx.google.com; dmarc=none header.from=example.com",
      "mx.google.com; dmarc=pass header.from=example.com.evil.net", "mx.google.com; dmarc=pass", "evil.net; dmarc=pass header.from=example.com",
      "mx.google.com.evil.net; dmarc=pass header.from=example.com", "mx.google.com; dmarc=fail header.from=example.com; dmarc=pass header.from=example.com",
    ]) expect(problems({}, { "authentication-results": a }), a).toContain("not verified");
    expect(problems({ sender: "a@sub.example.com" })).toContain("not verified");
  });

  it("no-reply and system senders", () => {
    for (const local of ["no-reply", "noreply", "no.reply", "do-not-reply", "donotreply", "MAILER-DAEMON", "postmaster", "bounces+123", "notifications", "newsletter", "orders-noreply", "bot"]) {
      expect(problems({ sender: `${local}@example.com` }), local).toContain("no-reply");
    }
    for (const local of ["botha", "norah", "alerta.m", "systema"]) expect(problems({ sender: `${local}@example.com` }, { "reply-to": "" }), local).toBe("");
  });

  it("auto-replies, out-of-office messages and bounces", () => {
    for (const h of [{ "auto-submitted": "Auto-Submitted: auto-generated" }, { "x-autoreply": "X-Autoreply: yes" }, { "x-autorespond": "1" }, { "x-auto-response-suppress": "All" }, { "x-failed-recipients": "b@example.com" }, { "content-type": "Content-Type: multipart/report; report-type=delivery-status" }, { "return-path": "Return-Path: <>" }]) {
      expect(problems({}, h), JSON.stringify(h)).toContain("automatic message");
    }
    for (const subject of ["Automatic reply: Hours", "Auto-Reply: x", "Out of Office", "Out of the office until Monday", "Undeliverable: Hours", "Delivery Status Notification (Failure)"]) expect(problems({ subject }), subject).toContain("automatic message");
    expect(problems({ body: "I am currently out of the office until 3 January." })).toContain("automatic message");
  });

  it("mailing lists and bulk mail", () => {
    for (const h of [{ "list-id": "List-Id: <a.b>" }, { "list-unsubscribe": "List-Unsubscribe: <mailto:x@y>" }, { "list-post": "x" }, { "feedback-id": "x" }, { precedence: "Precedence: bulk" }]) expect(problems({}, h), JSON.stringify(h)).toContain("mailing list");
  });

  it("another reply address, or an earlier conversation", () => {
    expect(problems({}, { "reply-to": "Reply-To: Other <other@example.net>" })).toContain("different address");
    expect(problems({}, { "reply-to": "Reply-To: undisclosed" })).toContain("different address");
    expect(problems({}, { "in-reply-to": "In-Reply-To: <x@y>" })).toContain("earlier conversation");
    expect(problems({}, { references: "References: <x@y>" })).toContain("earlier conversation");
    for (const subject of ["Re: Hours", "FW: Hours", "Re[2]: x", "AW: x"]) expect(problems({ subject }), subject).toContain("earlier conversation");
  });

  it("odd header input counts as no headers, and never refuses the enquiry", () => {
    expect(mailHeadersSchema.parse({ "authentication-results": AUTH })).toEqual({ "authentication-results": AUTH });
    for (const bad of ["x", 5, null, [], { evil: "x" }, { precedence: 5 }, { precedence: "x".repeat(5000) }]) {
      const got = mailHeadersSchema.safeParse(bad);
      expect(got.success).toBe(true);
      expect(got.data === undefined || Object.keys(got.data).length === 0, JSON.stringify(bad).slice(0, 40)).toBe(true);
    }
    expect(MAIL_HEADERS).toHaveLength(16);
  });
});
