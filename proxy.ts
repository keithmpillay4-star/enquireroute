import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { authEnabled, cookieName, extraHosts } from "./lib/session-config";

/**
 * Host-header check against DNS rebinding: a web page on another name that has been
 * pointed at 127.0.0.1 would send its own name in Host. Only the loopback names pass.
 * The port is whatever the request itself used.
 */
export function isAllowedHost(host: string | null | undefined, extra: readonly string[] = []): boolean {
  if (!host) return false;
  const h = host.trim();
  if (/^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/i.test(h)) return true;
  // Extra names from ALLOWED_HOSTS: an exact name, with an optional port. Nothing else.
  const m = /^([a-z0-9]([a-z0-9.-]*[a-z0-9])?)(:\d{1,5})?$/i.exec(h);
  return Boolean(m && extra.includes(m[1].toLowerCase()));
}

/** Pages that need no cookie: the login page, the two machine endpoints (each has its own X-Desk-Secret) and static assets. */
export function isOpenPath(pathname: string): boolean {
  return (
    pathname === "/login" ||
    pathname === "/api/triage" ||
    pathname === "/api/waiting" ||
    pathname === "/api/shopify/orders" || // checks Shopify's own signature
    pathname === "/api/agent/case" || // secret plus a one-time token
    pathname === "/api/agent/proposal" ||
    pathname === "/api/followups" || // secret
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico"
  );
}

/** A hosted preview needs a passcode at least this long, or it refuses every request. */
export const MIN_PASSCODE_LENGTH = 12;

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/**
 * HTTP Basic check for the hosted preview. The user name is ignored; the password must
 * equal the passcode. Both sides are hashed first so the comparison is constant-time
 * and does not leak the length.
 */
export function passcodeMatches(authorization: string | null | undefined, passcode: string): boolean {
  if (!authorization || passcode.length < MIN_PASSCODE_LENGTH) return false;
  const m = /^Basic\s+([A-Za-z0-9+/=]+)$/.exec(authorization.trim());
  if (!m) return false;
  const decoded = Buffer.from(m[1], "base64").toString("utf8");
  const colon = decoded.indexOf(":");
  if (colon < 0) return false;
  return timingSafeEqual(digest(decoded.slice(colon + 1)), digest(passcode));
}

export function proxy(request: NextRequest) {
  const passcode = process.env.PUBLIC_DEMO_PASSCODE;
  if (passcode !== undefined && passcode !== "") {
    // Hosted preview: the loopback Host check cannot apply, so a passcode guards everything.
    if (passcode.length < MIN_PASSCODE_LENGTH) {
      return new NextResponse("Preview is misconfigured", { status: 503 });
    }
    if (!passcodeMatches(request.headers.get("authorization"), passcode)) {
      return new NextResponse("Authentication required", {
        status: 401,
        headers: { "WWW-Authenticate": 'Basic realm="EnquireRoute preview", charset="UTF-8"' },
      });
    }
    return NextResponse.next();
  }
  const extra = extraHosts();
  if (!isAllowedHost(request.headers.get("host"), extra)) {
    return new NextResponse("Forbidden", { status: 403 });
  }
  // Fail closed: reachable under a non-local name without a password means anyone who finds it can read enquiries.
  if (extra.length > 0 && !authEnabled()) {
    return new NextResponse(
      "EnquireRoute will not serve other hosts without a password. Add an account (npm run user -- add <name>) and set REQUIRE_LOGIN=1 (or set OWNER_PASSWORD_HASH).",
      { status: 503 },
    );
  }
  // With a password set, send visitors with no cookie to the login page early. The real check is
  // in every page and action (lib/session.ts); this only saves a round trip.
  if (authEnabled() && !isOpenPath(request.nextUrl.pathname) && !request.cookies.get(cookieName())?.value) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
}
