/**
 * Sign-in settings read from the environment. No imports from the database or Next here, so the
 * proxy and the pages can both use it.
 *
 *  REQUIRE_LOGIN=1     every page needs a sign-in; accounts come from `npm run user -- add`.
 *  OWNER_PASSWORD_HASH  older single-password setting from `npm run set-password`. Also turns sign-in on,
 *                      and signs in as the user "owner".
 *  COOKIE_SECURE=1     use when served over HTTPS: adds the Secure flag and the __Host- prefix.
 *  ALLOWED_HOSTS       extra Host names (comma separated) beyond localhost. Needs a password.
 *  TRUST_PROXY=1       read the client address from X-Forwarded-For (only behind your own proxy).
 */
export function authEnabled(env: Partial<NodeJS.ProcessEnv> = process.env): boolean {
  return env.REQUIRE_LOGIN === "1" || Boolean(env.OWNER_PASSWORD_HASH?.trim());
}

export function secureCookies(env: Partial<NodeJS.ProcessEnv> = process.env): boolean {
  return env.COOKIE_SECURE === "1";
}

export function cookieName(env: Partial<NodeJS.ProcessEnv> = process.env): string {
  return secureCookies(env) ? "__Host-er_session" : "er_session";
}

/** Extra allowed Host names from ALLOWED_HOSTS: lower case, no port, plain names only. */
export function extraHosts(env: Partial<NodeJS.ProcessEnv> = process.env): string[] {
  return (env.ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter((h) => /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(h));
}
