"use client";

import { useActionState } from "react";
import type { ShadowOutcome } from "../db/schema";
import type { FormState } from "../lib/review-actions";
import { ErrorLine } from "./ReviewForms";

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

const OUTCOME: Record<ShadowOutcome, string> = {
  unchanged: "A person approved it unchanged, so it counts as right.",
  wording: "A person changed only the wording, so it counts as right.",
  wrong: "Counted as wrong. This kind of enquiry is not sent automatically until the count is started again.",
  rejected: "A person rejected it. This kind of enquiry is not sent automatically until the count is started again.",
  automatic: "It was sent with no person. If it was wrong, say so here.",
};

/** Shadow mode, next to each reply: would it have gone out with no person, and what happened to it. */
export function ShadowNote({ held, waiting, outcome, markWrong }: { held: string[]; waiting: boolean; outcome: ShadowOutcome | null; markWrong: Action | null }) {
  const [state, act, pending] = useActionState(markWrong ?? (async () => ({ error: null })), { error: null });
  if (held.length > 0) {
    return (
      <details className="border-l-2 border-line pl-4 text-sm">
        <summary className="cursor-pointer rounded-sm text-ink-2 hover:text-ink">Would not have been sent automatically</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-2">{held.map((h, i) => <li key={i} className="break-words">{h}</li>)}</ul>
      </details>
    );
  }
  return (
    <section aria-label="Automatic sending" data-shadow="would-send" className="border-l-2 border-line pl-4 text-sm">
      <p className="font-medium">{outcome === "automatic" ? "Sent automatically" : "Would have been sent automatically"}</p>
      <p className="mt-1 text-ink-2">
        {outcome ? OUTCOME[outcome] : waiting ? "Every check passed. Read it as if nobody else will: your decision is what the record is made of." : "It is not part of the record."}
      </p>
      {markWrong && outcome && outcome !== "wrong" && outcome !== "rejected" ? (
        <form action={act} className="mt-3">
          <button type="submit" disabled={pending} className="btn btn-secondary">This reply was wrong</button>
          <ErrorLine id="wrong-error" state={state} />
        </form>
      ) : null}
    </section>
  );
}

/** What each sentence of the draft rests on. */
export function SourceList({ sources, entries }: { sources: { sentence: string; ids: string[] }[]; entries: Map<string, string> }) {
  return (
    <details className="mt-4 max-w-[680px] text-sm">
      <summary className="cursor-pointer rounded-sm text-ink-2 hover:text-ink">Sources: {sources.length} {sources.length === 1 ? "sentence" : "sentences"} matched to your business facts</summary>
      <ol className="mt-3 space-y-3">
        {sources.map((s, i) => (
          <li key={i} className="break-words">
            <p>{s.sentence}</p>
            <ul className="mt-1 space-y-1 border-l-2 border-line pl-3 text-[13px] text-ink-2">
              {s.ids.map((id) => <li key={id}><span className="font-mono text-xs text-ink-3">{id}</span> {entries.get(id) ?? "This entry is no longer in the business file"}</li>)}
            </ul>
          </li>
        ))}
      </ol>
    </details>
  );
}
