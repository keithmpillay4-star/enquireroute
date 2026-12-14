"use client";

import { useActionState } from "react";
import type { FormState } from "../lib/review-actions";

/** Delete every enquiry. No window.confirm: the server refuses unless the box is ticked. */
export function DeleteAllForm({
  action,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
}) {
  const [state, act, pending] = useActionState(action, { error: null } as FormState);
  return (
    <details className="card mt-12 px-4 py-3">
      <summary className="cursor-pointer rounded-sm text-sm text-ink-2 hover:text-ink">Data controls: delete all enquiries</summary>
      <form action={act} className="mt-4 max-w-xl">
        <p className="text-sm text-ink-2">Permanently removes every enquiry and its text (POPIA). AI call logs keep no enquiry text.</p>
        <label className="mt-4 flex items-start gap-2 text-sm">
          <input type="checkbox" name="confirm" value="yes" required className="mt-1 size-4 accent-accent" />
          <span>I understand this deletes all enquiries and cannot be undone</span>
        </label>
        <button type="submit" disabled={pending} className="btn btn-danger mt-4">
          Delete all enquiries
        </button>
        {state.error ? <p role="alert" className="callout tag-danger mt-4">{state.error}</p> : null}
        {state.message ? <p role="status" className="mt-4 text-sm text-ink-2">{state.message}</p> : null}
      </form>
    </details>
  );
}
