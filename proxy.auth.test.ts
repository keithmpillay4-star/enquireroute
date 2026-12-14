import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isAllowedHost, isOpenPath, proxy } from "./proxy";
import { cookieName, extraHosts } from "./lib/session-config";

const HASH = "scrypt:32768:8:1:c2FsdHNhbHRzYWx0:aGFzaA==";

function req(path: string, opts: { host?: string; cookie?: string } = {}) {
  const host = opts.host ?? "127.0.0.1:3000";
  const headers: Record<string, string> = { host };
  if (opts.cookie) headers.cookie = opts.cookie;
  return new NextRequest(`http://${host}${path}`, { headers });
}

afterEach(() => vi.unstubAllEnvs());

describe("owner sign-in in the proxy", () => {
  it("does nothing extra when no password is set (local-only mode)", () => {
    vi.stubEnv("OWNER_PASSWORD_HASH", "");
    expect(proxy(req("/")).status).toBe(200);
  });

  it("sends a visitor with no cookie to /login when a password is set", () => {
    vi.stubEnv("OWNER_PASSWORD_HASH", HASH);
    const r = proxy(req("/enquiry/1"));
    expect(r.status).toBe(307);
    expect(new URL(r.headers.get("location") ?? "").pathname).toBe("/login");
  });

  it("lets a visitor with a cookie through (the page and actions check it for real)", () => {
    vi.stubEnv("OWNER_PASSWORD_HASH", HASH);
    expect(proxy(req("/", { cookie: `${cookieName()}=abc` })).status).toBe(200);
  });

  it("leaves the login page, the intake endpoint and static files open", () => {
    vi.stubEnv("OWNER_PASSWORD_HASH", HASH);
    for (const p of ["/login", "/api/triage", "/api/waiting", "/_next/static/chunk.js", "/favicon.ico"]) {
      expect(proxy(req(p)).status, p).toBe(200);
    }
    expect(isOpenPath("/login/extra")).toBe(false);
    expect(isOpenPath("/api/triage/other")).toBe(false);
  });

  it("still refuses a non-local Host when a password is set", () => {
    vi.stubEnv("OWNER_PASSWORD_HASH", HASH);
    expect(proxy(req("/", { host: "evil.example" })).status).toBe(403);
  });
});

describe("ALLOWED_HOSTS", () => {
  it("is empty by default and ignores junk entries", () => {
    expect(extraHosts({})).toEqual([]);
    expect(extraHosts({ ALLOWED_HOSTS: "Desk.Example.com, ,bad host,x/y,10.0.0.5" })).toEqual(["desk.example.com", "10.0.0.5"]);
  });

  it("lets a listed name through isAllowedHost, with or without a port, and nothing else", () => {
    expect(isAllowedHost("desk.example.com", ["desk.example.com"])).toBe(true);
    expect(isAllowedHost("DESK.example.com:8443", ["desk.example.com"])).toBe(true);
    expect(isAllowedHost("other.example.com", ["desk.example.com"])).toBe(false);
    expect(isAllowedHost("desk.example.com.evil.net", ["desk.example.com"])).toBe(false);
    expect(isAllowedHost("desk.example.com@evil.net", ["desk.example.com"])).toBe(false);
    expect(isAllowedHost("desk.example.com", [])).toBe(false);
  });

  it("fails closed: a listed name without a password gets a 503", () => {
    vi.stubEnv("OWNER_PASSWORD_HASH", "");
    vi.stubEnv("ALLOWED_HOSTS", "desk.example.com");
    const r = proxy(req("/", { host: "desk.example.com" }));
    expect(r.status).toBe(503);
  });

  it("serves a listed name once a password is set", () => {
    vi.stubEnv("OWNER_PASSWORD_HASH", HASH);
    vi.stubEnv("ALLOWED_HOSTS", "desk.example.com");
    expect(proxy(req("/login", { host: "desk.example.com" })).status).toBe(200);
    expect(proxy(req("/", { host: "desk.example.com" })).status).toBe(307);
  });

  it("uses the __Host- cookie name when cookies are secure", () => {
    vi.stubEnv("COOKIE_SECURE", "1");
    expect(cookieName()).toBe("__Host-er_session");
    vi.stubEnv("COOKIE_SECURE", "");
    expect(cookieName()).toBe("er_session");
  });
});
