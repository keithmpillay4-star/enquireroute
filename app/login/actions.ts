"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "../../db/client";
import { clearFailures, createSession, destroySession, recordFailure, waitMsFor } from "../../lib/auth";
import { normalizeUsername, verifyLogin } from "../../lib/users";
import type { FormState } from "../../lib/review-actions";
import { authEnabled, cookieName } from "../../lib/session-config";
import { clientKey, SESSION_COOKIE_OPTIONS } from "../../lib/session";

const MAX_PASSWORD_CHARS = 1000;

export async function loginAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (!authEnabled()) redirect("/");
  let failure: string | null = null;
  try {
    const db = getDb();
    const key = await clientKey();
    const now = Date.now();
    const name = normalizeUsername(form.get("username")) ?? "invalid";
    const keys = [key, `user:${name}`]; // delay by address AND by account, so spreading guesses across addresses does not help
    const wait = waitMsFor(db, keys, now);
    if (wait > 0) {
      failure = `Too many tries. Please wait ${Math.ceil(wait / 1000)} seconds and try again.`;
    } else {
      const raw = form.get("password");
      const password = typeof raw === "string" ? raw : "";
      const who =
        password.length > 0 && password.length <= MAX_PASSWORD_CHARS
          ? await verifyLogin(db, form.get("username"), password)
          : null;
      if (!who) {
        for (const k of keys) recordFailure(db, k, now);
        failure = "That username or password is not right."; // never says which one
      } else {
        clearFailures(db, key);
        clearFailures(db, `user:${who}`);
        (await cookies()).set(cookieName(), createSession(db, now, who), SESSION_COOKIE_OPTIONS());
      }
    }
  } catch {
    console.error("sign-in failed: storage error");
    return { error: "Something went wrong. Please try again." };
  }
  if (failure) return { error: failure };
  redirect("/"); // outside try/catch: redirect() throws
}

export async function logoutAction(): Promise<void> {
  const jar = await cookies();
  if (authEnabled()) {
    try {
      destroySession(getDb(), jar.get(cookieName())?.value);
    } catch {
      console.error("sign-out: could not remove the session");
    }
  }
  jar.delete(cookieName());
  redirect("/login");
}
