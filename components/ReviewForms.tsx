"use client";

import { useActionState } from "react";
import { MAX_REASON_CHARS, MAX_REPLY_CHARS } from "../lib/limits";
import type { FormState } from "../lib/review-actions";

type Action = (prev: FormState, form: FormData) => Promise<FormState>;
const initial: FormState = { error: null };

export function ErrorLine({ id, state }: { id: string; state: FormState }) {
  return state.error ? (
    <p id={id} role="alert" className="callout tag-danger mt-3">
      {state.error}
    </p>
  ) : null;
}

export type ReviewActions = {
  approve: Action;
  edit: Action;
  reject: Action;
};

/** Present when approving also sends (SEND_MODE on). */
export type SendOffer = {
  to: string;
  subject: string;
  /** SEND_MODE=mock: nothing really leaves. */
  test: boolean;
  /** The checks have not been cleared, so approving is not possible yet. */
  blocked: boolean;
  /** Tie the click to what the page showed (lib/send/flags.ts). */
  shown: { draft: string; edit: string; suggestion: string };
};

/** Who gets the email and what it is called, next to the button that sends it. */
export function SendNote({ id, send }: { id: string; send: SendOffer }) {
  return (
    <div id={id} className="mb-3 text-[13px] text-ink-2">
      {send.blocked ? <p className="text-warn">Clear the checks before you approve.</p> : null}
      <p className="break-words">{send.test ? "Test mode: no email leaves. It would go to " : "Approving sends this now to "}<span className="break-words text-ink">{send.to}</span></p>
      <p className="break-words">Subject: <span className="text-ink">{send.subject}</span></p>
      {send.test ? null : <p>You cannot take it back.</p>}
    </div>
  );
}

/** The suggested reply's own approve button. */
export function SuggestionForm({ action, openedAt, send }: { action: Action; openedAt: number; send?: SendOffer }) {
  const [state, act, pending] = useActionState(action, initial);
  return (
    <form action={act} className="mt-3">
      <input type="hidden" name="openedAt" value={openedAt} />
      {send ? <input type="hidden" name="shown" value={send.shown.suggestion} /> : null}
      {send ? <SendNote id="suggestion-send-note" send={send} /> : null}
      <button type="submit" disabled={pending || send?.blocked} aria-describedby={send ? "suggestion-send-note" : undefined} className="btn btn-primary">
        {!send ? "Approve this suggestion" : send.test ? "Approve and test send" : "Approve and send this suggestion"}
      </button>
      <ErrorLine id="suggestion-error" state={state} />
    </form>
  );
}

/**
 * Action forms for a waiting enquiry. `openedAt` (epoch ms, set when the page was
 * rendered) travels in a hidden field so the server can work out review_seconds.
 * While any one decision is being saved, ALL the decision buttons are disabled so a
 * second, conflicting decision cannot be started.
 */
export function ReviewForms({
  actions,
  openedAt,
  draft,
  canApprove,
  suggested = false,
  shadow = false,
  send,
}: {
  actions: ReviewActions;
  openedAt: number;
  draft: string;
  canApprove: boolean;
  /** A suggestion is shown, so approving the first draft is no longer the main action. */
  suggested?: boolean;
  /** This reply counts towards automatic sending, so an edit has to say whether the draft was wrong. */
  shadow?: boolean;
  send?: SendOffer;
}) {
  const [aState, aAct, aPending] = useActionState(actions.approve, initial);
  const [eState, eAct, ePending] = useActionState(actions.edit, initial);
  const [rState, rAct, rPending] = useActionState(actions.reject, initial);
  const pending = aPending || ePending || rPending;
  const hidden = <input type="hidden" name="openedAt" value={openedAt} />;
  const draftLabel = suggested ? "Approve the first draft instead" : "Approve draft as written";
  const sendLabel = send?.test ? "Approve and test send" : "Approve and send";
  return (
    <div className="card p-5">
      {send ? <SendNote id="send-note" send={send} /> : null}
      <form action={aAct}>
        {hidden}
        {send ? <input type="hidden" name="shown" value={send.shown.draft} /> : null}
        <button
          type="submit"
          disabled={!canApprove || pending || send?.blocked}
          aria-describedby={!canApprove ? "no-draft-note" : send ? "send-note" : undefined}
          className={`btn h-11 w-full ${suggested ? "btn-secondary" : "btn-primary"}`}
        >
          {!send ? draftLabel : suggested ? `${sendLabel} first draft` : sendLabel}
        </button>
        {!canApprove ? (
          <p id="no-draft-note" className="mt-2 text-xs text-ink-3">There is no draft to approve.</p>
        ) : null}
        <ErrorLine id="approve-error" state={aState} />
      </form>

      <details className="group mt-4 border-t border-line pt-1" open={eState.error ? true : undefined}>
        <summary className="h-11 cursor-pointer rounded-sm text-sm font-medium leading-[44px] hover:text-accent">
          {send ? "Edit the reply, then approve and send" : "Edit the reply, then approve"}
        </summary>
        <form action={eAct} className="pb-3">
          {hidden}
          {send ? <input type="hidden" name="shown" value={send.shown.edit} /> : null}
          <label htmlFor="finalReply" className="block text-[13px] text-ink-2">Edited reply</label>
          <textarea
            id="finalReply"
            name="finalReply"
            required
            maxLength={MAX_REPLY_CHARS}
            rows={12}
            defaultValue={eState.finalReply ?? draft}
            aria-invalid={eState.error ? true : undefined}
            aria-describedby={eState.error ? "edit-error" : undefined}
            className="field mt-2 bg-paper font-serif text-[15px] leading-6"
          />
          {shadow ? (
            <label className="mt-3 flex items-start gap-2 text-sm">
              <input type="checkbox" name="wordingOnly" value="yes" className="mt-1 size-4 accent-accent" />
              <span>The draft was correct. I only changed the wording. <span className="text-ink-3">Leave this empty if anything in it was wrong or missing.</span></span>
            </label>
          ) : null}
          <button type="submit" disabled={pending || send?.blocked} aria-describedby={send ? "send-note" : undefined} className="btn btn-secondary mt-3">
            {send ? `${sendLabel} the edited reply` : "Approve edited reply"}
          </button>
          <ErrorLine id="edit-error" state={eState} />
        </form>
      </details>

      <details className="group border-t border-line pt-1" open={rState.error ? true : undefined}>
        <summary className="h-11 cursor-pointer rounded-sm text-sm font-medium leading-[44px] hover:text-accent">
          Reject with a reason
        </summary>
        <form action={rAct} className="pb-1">
          {hidden}
          <label htmlFor="reason" className="block text-[13px] text-ink-2">Reason for rejecting (required)</label>
          <textarea
            id="reason"
            name="reason"
            required
            rows={3}
            maxLength={MAX_REASON_CHARS}
            aria-invalid={rState.error ? true : undefined}
            aria-describedby={rState.error ? "reject-error" : undefined}
            className="field mt-2"
          />
          <button type="submit" disabled={pending} className="btn btn-danger mt-3">
            Reject
          </button>
          <ErrorLine id="reject-error" state={rState} />
        </form>
      </details>
    </div>
  );
}

/** Delete one enquiry (POPIA). Two steps: tick the box, then press the button. */
export function DeleteForm({ action }: { action: Action }) {
  const [state, act, pending] = useActionState(action, initial);
  return (
    <form action={act}>
      <p className="text-sm text-ink-2">Delete this enquiry and its text permanently.</p>
      <label className="mt-4 flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="confirm"
          value="yes"
          required
          aria-describedby={state.error ? "delete-error" : undefined}
          className="mt-1 size-4 accent-accent"
        />
        <span>I understand this cannot be undone</span>
      </label>
      <button type="submit" disabled={pending} className="btn btn-danger mt-4">
        Delete this enquiry
      </button>
      <ErrorLine id="delete-error" state={state} />
    </form>
  );
}
