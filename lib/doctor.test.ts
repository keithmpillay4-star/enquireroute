import { describe, expect, it } from "vitest";
import { diagnose, exitCode, type DoctorInput } from "./doctor";

const GOOD_HASH = "scrypt:32768:8:1:c2FsdHNhbHRzYWx0:aGFzaA==";
const base = (over: Partial<DoctorInput> = {}, env: Record<string, string> = {}): DoctorInput => ({
  env: { DESK_SECRET: "x".repeat(40), AI_MODE: "mock", ...env },
  nodeVersion: "v22.20.0",
  envLocalExists: true,
  businessFile: "---\nname: Acme\n---\nFacts",
  dbTables: ["enquiries", "ai_calls", "sessions", "login_attempts", "users", "sends", "shadow", "auto_switches"],
  n8nReachable: null,
  ...over,
});
const text = (i: DoctorInput) => diagnose(i).map((f) => `${f.level}: ${f.text}`).join("\n");

describe("doctor", () => {
  it("passes a healthy local setup, with only the no-password warning", () => {
    const f = diagnose(base());
    expect(exitCode(f)).toBe(0);
    expect(f.filter((x) => x.level === "warn").map((x) => x.text).join()).toMatch(/Sign-in is off/);
  });
  it("fails on a placeholder or short secret", () => {
    expect(exitCode(diagnose(base({}, { DESK_SECRET: "change-me" })))).toBe(1);
    expect(exitCode(diagnose(base({}, { DESK_SECRET: "short" })))).toBe(1);
    expect(exitCode(diagnose(base({ env: {} })))).toBe(1);
  });
  it("fails real mode with no key, and never prints the key", () => {
    const i = base({}, { AI_MODE: "real", ANTHROPIC_API_KEY: "sk-ant-SECRETVALUE" });
    expect(text(i)).not.toContain("SECRETVALUE");
    expect(exitCode(diagnose(i))).toBe(0);
    expect(exitCode(diagnose(base({}, { AI_MODE: "real" })))).toBe(1);
    expect(exitCode(diagnose(base({}, { AI_MODE: "banana" })))).toBe(1);
  });
  it("fails when the database is missing or not migrated", () => {
    expect(exitCode(diagnose(base({ dbTables: null })))).toBe(1);
    expect(text(base({ dbTables: ["enquiries"] }))).toMatch(/missing: ai_calls, sessions, login_attempts, users, sends, shadow, auto_switches/);
  });
  it("fails when ALLOWED_HOSTS is set without a password, and warns without secure cookies", () => {
    expect(exitCode(diagnose(base({}, { ALLOWED_HOSTS: "desk.example.com" })))).toBe(1);
    const t = text(base({}, { ALLOWED_HOSTS: "desk.example.com", OWNER_PASSWORD_HASH: GOOD_HASH }));
    expect(t).toMatch(/warn: ALLOWED_HOSTS is set but COOKIE_SECURE/);
    expect(t).not.toMatch(/fail/);
  });
  it("accepts a well-formed hash and rejects a malformed one without printing it", () => {
    expect(text(base({}, { OWNER_PASSWORD_HASH: GOOD_HASH }))).toMatch(/Owner password is set/);
    const bad = base({}, { OWNER_PASSWORD_HASH: "plaintextpassword" });
    expect(exitCode(diagnose(bad))).toBe(1);
    expect(text(bad)).not.toContain("plaintextpassword");
  });
  it("says whether approving sends, fails a bad send setting, and never prints a credential", () => {
    expect(text(base())).toMatch(/ok: Sending is off/);
    expect(text(base({}, { SEND_MODE: "mock", REQUIRE_LOGIN: "1" }))).toMatch(/ok: SEND_MODE is mock/);
    expect(exitCode(diagnose(base({}, { SEND_MODE: "mock" })))).toBe(1);
    const live = base({}, { SEND_MODE: "gmail", REQUIRE_LOGIN: "1", AI_MODE: "real", ANTHROPIC_API_KEY: "KEYVALUE", GMAIL_CLIENT_ID: "IDVALUE", GMAIL_CLIENT_SECRET: "SECRETVALUE", GMAIL_REFRESH_TOKEN: "TOKENVALUE" });
    expect(text(live)).toMatch(/warn: SEND_MODE is gmail: approving a reply emails the customer, at most 10 an hour/);
    expect(text(live)).not.toMatch(/KEYVALUE|IDVALUE|SECRETVALUE|TOKENVALUE/);
  });
  it("warns about the business profile and old Node, and reports n8n", () => {
    expect(text(base({ businessFile: "# just facts" }))).toMatch(/warn: business.md has no front matter/);
    expect(text(base({ businessFile: null }))).toMatch(/fail: The business file/);
    expect(text(base({ nodeVersion: "v18.0.0" }))).toMatch(/fail: Node v18.0.0 is too old/);
    expect(text(base({ n8nReachable: false }, { N8N_APPROVAL_URL: "http://127.0.0.1:5678/webhook/x" }))).toMatch(/warn: n8n did not answer/);
    expect(text(base({ n8nReachable: true }, { N8N_APPROVAL_URL: "http://127.0.0.1:5678/webhook/x" }))).toMatch(/ok: n8n answered/);
  });
});
