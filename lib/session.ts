/**
 * Sign-in for pages and server actions (Next.js request scope). The database check happens
 * here, in every page and every action. The proxy only sends people without a cookie to the login
 * page early; it is a convenience, not the protection.
 */
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "../db/client";
import { sessionUser } from "./auth";
import { authEnabled, cookieName, secureCookies } from "./session-config";

/** Call first in every page loader and server action. Sends a signed-out visitor to /login. */
export async function requireOwner(): Promise<string | null> {
  if (!authEnabled()) return null; // local-only mode: no sign-in configured
  const token = (await cookies()).get(cookieName())?.value;
  const who = sessionUser(getDb(), token, Date.now());
  if (!who) redirect("/login");
  return who;
}

/** True when a password is set and this browser holds a live session (used to show the sign-out button). */
export async function signedInUser(): Promise<string | null> {
  if (!authEnabled()) return null;
  return sessionUser(getDb(), (await cookies()).get(cookieName())?.value, Date.now());
}

/**
 * Who is signing in, for the failure delay. Only behind your own proxy (TRUST_PROXY=1) is the
 * address trusted; otherwise everyone shares one key, because a client-supplied header must not
 * be believed.
 */
export async function clientKey(): Promise<string> {
  if (process.env.TRUST_PROXY !== "1") return "direct";
  const forwarded = (await headers()).get("x-forwarded-for") ?? "";
  const first = forwarded.split(",")[0]?.trim().slice(0, 64);
  return first || "direct";
}

export const SESSION_COOKIE_OPTIONS = () =>
  ({
    httpOnly: true,
    sameSite: "strict",
    secure: secureCookies(),
    path: "/",
    maxAge: 7 * 24 * 60 * 60,
  }) as const;
