"use client";

import { useActionState } from "react";
import type { FormState } from "../lib/review-actions";

export function LoginForm({ action }: { action: (prev: FormState, form: FormData) => Promise<FormState> }) {
  const [state, act, pending] = useActionState(action, { error: null } as FormState);
  return (
    <form action={act} className="card mt-8 max-w-sm px-5 py-5">
      <label htmlFor="username" className="block text-[13px] text-ink-2">Username</label>
      <input
        id="username"
        name="username"
        type="text"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        required
        maxLength={64}
        className="mt-1 h-11 w-full rounded-[4px] border border-line bg-surface px-3 text-base"
      />
      <label htmlFor="password" className="mt-4 block text-[13px] text-ink-2">Password</label>
      <input
        id="password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        maxLength={1000}
        aria-describedby={state.error ? "login-error" : undefined}
        className="mt-1 h-11 w-full rounded-[4px] border border-line bg-surface px-3 text-base"
      />
      <button type="submit" disabled={pending} className="btn btn-primary mt-4 w-full">
        Sign in
      </button>
      {state.error ? (
        <p id="login-error" role="alert" className="callout tag-danger mt-4">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
