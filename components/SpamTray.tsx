"use client";

import { useActionState } from "react";
import type { FormState } from "../lib/review-actions";

/**
 * Shown only when spam is waiting that nothing else flagged. One button rejects all of it. Spam that
 * reads like a complaint or carries instructions is flagged for a person and is not counted here.
 */
export function SpamTray({ count, action }: { count: number; action: (prev: FormState) => Promise<FormState> }) {
  const [state, act, pending] = useActionState(action, { error: null } as FormState);
  if (count === 0 && !state.message) return null;
  return (
    <form action={act} className="mb-8 flex flex-wrap items-center gap-x-4 gap-y-2 border-y border-line py-3">
      {count > 0 ? (
        <>
          <p className="text-sm text-ink-2">
            {count} {count === 1 ? "enquiry looks" : "enquiries look"} like spam and nothing else was flagged.
          </p>
          <button type="submit" disabled={pending} className="btn btn-secondary">
            Reject {count} spam
          </button>
        </>
      ) : null}
      {state.message ? <p role="status" className="text-sm text-ink-2">{state.message}</p> : null}
      {state.error ? <p role="alert" className="callout tag-danger">{state.error}</p> : null}
    </form>
  );
}
