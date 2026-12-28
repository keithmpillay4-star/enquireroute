"use client";

import { useActionState } from "react";
import type { SendState } from "../db/schema";
import type { FormState } from "../lib/review-actions";
import { ErrorLine } from "./ReviewForms";

type Action = (prev: FormState, form: FormData) => Promise<FormState>;
const initial: FormState = { error: null };
const note = "border-l-2 pl-4 text-sm";

export type Attempt = { id: number; label: string; error: string | null; time: string; by: string; to: string | null; messageId: string | null };

/** What the checks found, and the button a person presses once they have dealt with it. Only shown when approving sends. */
export function ClearChecks({ action, flags, flagsKey, clearedBy }: { action: Action; flags: string[]; flagsKey: string; clearedBy: string | null }) {
  const [state, act, pending] = useActionState(action, initial);
  return (
    <section aria-label="Checks" className={`${note} ${clearedBy ? "border-line" : "border-warn"}`}>
      <p className={`font-medium ${clearedBy ? "" : "text-warn"}`}>{clearedBy ? `Checks cleared by ${clearedBy}` : "Check before approving"}</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 marker:text-ink-3">
        {flags.map((f, i) => <li key={i} className="break-words">{f}</li>)}
      </ol>
      {clearedBy ? null : (
        <form action={act} className="mt-3">
          <input type="hidden" name="flags" value={flagsKey} />
          <button type="submit" disabled={pending} className="btn btn-secondary">I have checked these</button>
          <p className="mt-2 text-[13px] text-ink-3">This does not send anything. It lets you approve the reply.</p>
          <ErrorLine id="checks-error" state={state} />
        </form>
      )}
    </section>
  );
}

const HEADING: Record<SendState, string> = {
  sent: "Reply sent",
  sending: "Sending the reply",
  failed: "Reply not sent",
  unknown: "The reply may not have been sent",
};

/** The record of every attempt to send this reply, and a retry when it did not go out. */
export function SendPanel({
  state,
  attempts,
  retry,
  test,
  to,
  subject,
}: {
  state: SendState;
  /** Newest first. */
  attempts: Attempt[];
  /** Null while sending is off. */
  retry: Action | null;
  test: boolean;
  to: string;
  subject: string;
}) {
  const [result, act, pending] = useActionState(retry ?? (async () => initial), initial);
  const last = attempts[0];
  const bad = state === "failed" || state === "unknown";
  return (
    <section aria-label="Sending" data-send-state={state} className={`${note} ${bad ? "border-danger" : "border-accent"}`}>
      <p role={bad ? "alert" : undefined} className={`font-medium ${bad ? "text-danger" : ""}`}>
        {state === "sent" ? (last.label.startsWith("Sent") ? (last.label === "Sent" ? HEADING.sent : "Reply sent automatically, with no person") : last.label) : HEADING[state]}
      </p>
      {last.error ? <p className="mt-1">{last.error}.</p> : null}
      {state === "failed" ? <p className="mt-1">The reply is approved but has not gone out.</p> : null}
      {state === "unknown" ? <p className="mt-1">Look in Gmail&rsquo;s Sent folder. If the reply is there, do nothing more here.</p> : null}
      {state === "sending" ? <p className="mt-1">Reload the page in a moment to see the result.</p> : null}

      {bad && retry ? (
        <form action={act} className="mt-3">
          <input type="hidden" name="mode" value={test ? "mock" : "gmail"} />
          {state === "unknown" ? (
            <label className="mb-3 flex items-start gap-2">
              <input type="checkbox" name="checkedSent" value="yes" required className="mt-1 size-4 accent-accent" />
              <span>I looked in the Sent folder and this reply is not there</span>
            </label>
          ) : null}
          <p id="retry-note" className="mb-3 break-words text-[13px] text-ink-2">
            {test ? "Test mode: no email leaves. It would go to " : "Sends now to "}<span className="break-words text-ink">{to}</span>. Subject: <span className="text-ink">{subject}</span>
          </p>
          <button type="submit" disabled={pending} aria-describedby="retry-note" className="btn btn-secondary">{test ? "Retry the test send" : "Retry sending"}</button>
          <ErrorLine id="retry-error" state={result} />
        </form>
      ) : bad ? (
        <p className="mt-1">Sending is off, so it cannot be retried here.</p>
      ) : null}

      <ol className="mt-3 space-y-2 text-[13px] text-ink-2" aria-label="Send attempts, newest first">
        {attempts.map((a) => (
          <li key={a.id} className="break-words">
            {a.label}, {a.time}, by {a.by}{a.to ? <>, to <span className="break-all">{a.to}</span></> : null}
            {a.error && a !== last ? `. ${a.error}` : ""}
            {a.messageId ? <span className="block break-all font-mono text-xs text-ink-3">Message id {a.messageId}</span> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
