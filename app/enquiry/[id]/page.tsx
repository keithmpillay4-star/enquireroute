import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "../../../db/client";
import { getEnquiry } from "../../../db/queries";
import { openedStamp, parseId } from "../../../lib/review-actions";
import { formatReceived } from "../../../lib/review-data";
import { categoryLabel, failureReason, STATUS_LABEL, urgencyLabel } from "../../../lib/labels";
import { DeleteForm, ReviewForms, SuggestionForm, type SendOffer } from "../../../components/ReviewForms";
import { loadProfile } from "../../../lib/profile";
import { requireOwner } from "../../../lib/session";
import { QuoteCard } from "../../../components/QuoteCard";
import { loadBusinessMd } from "../../../lib/business-facts";
import { caseView } from "../../../lib/cases";
import { Letter } from "../../../components/Letter";
import { approveAction, deleteAction, editAction, rejectAction, retryDraftAction, approveSuggestionAction, updateDetailsAction, outcomeAction, clearFlagsAction, retrySendAction, markWrongAction } from "./actions";
import { sendStatus } from "../../../config";
import { shadowOutcome } from "../../../lib/auto-record";
import { parseKnowledge } from "../../../lib/knowledge";
import { ShadowNote, SourceList } from "../../../components/AutoNotes";
import { ClearChecks, SendPanel } from "../../../components/SendPanel";
import { replySubject } from "../../../lib/after-approval";
import { flagsCleared, flagsKey, flagsOn, shownKey } from "../../../lib/send/flags";
import { sendError, sendLabel, sendsFor, stateOf } from "../../../lib/send/records";

// Same pattern as app/page.tsx: the read happens behind connection() inside Suspense,
// so it runs per request and is never cached or prerendered.
// params is a Promise; PageProps<'/enquiry/[id]'> is the generated helper type
// (docs: app/api-reference/file-conventions/page.md, dynamic-routes.md).
async function Detail({ params }: { params: Promise<{ id: string }> }) {
  const { id: rawId } = await params;
  const id = parseId(rawId);
  if (id === null) notFound();
  await connection();
  await requireOwner();
  const e = getEnquiry(getDb(), id);
  if (!e) notFound();

  // Moment this page was rendered for the reviewer; sent back as a hidden field.
  const openedAt = openedStamp();
  const profile = loadProfile();
  const waiting = e.status === "waiting";
  let quote: ReturnType<typeof caseView> = null;
  try {
    if (e.category === "pricing" || e.category === "booking") quote = caseView(getDb(), e.caseId, loadBusinessMd(), profile);
  } catch {
    // No business file: the page still works without a quote.
  }
  let entries = new Map<string, string>();
  if (e.sources?.length) {
    try {
      const k = parseKnowledge(loadBusinessMd());
      entries = new Map([...k.entries, ...k.exact].map((x) => [x.id, x.text]));
    } catch {
      // The ids are still shown.
    }
  }
  const sending = sendStatus();
  let flags: string[] = [];
  if (sending.on && waiting) {
    let facts: string | null = null;
    try {
      facts = loadBusinessMd();
    } catch {
      // flagsOn holds a quote it cannot check.
    }
    flags = flagsOn(getDb(), e, facts);
  }
  const cleared = flagsCleared(e, flags);
  const send: SendOffer | undefined = sending.on && waiting
    ? {
        to: e.sender,
        subject: replySubject(e.subject),
        test: sending.config.mode === "mock",
        blocked: !cleared,
        shown: { draft: shownKey(e, e.draft, sending.config.mode), edit: shownKey(e, null, sending.config.mode), suggestion: shownKey(e, e.proposal, sending.config.mode) },
      }
    : undefined;
  const attempts = sendsFor(getDb(), e.id);
  const dot = { waiting: "bg-warn", approved: "bg-accent", edited: "bg-edited", rejected: "bg-rejected", failed: "bg-danger" }[e.status];
  const decided = e.status === "approved" || e.status === "edited";
  const letterText = decided ? (e.finalReply ?? e.draft ?? "") : (e.draft ?? "");
  const original = decided && e.draft && e.draft !== letterText ? e.draft : null;
  const meta = "text-sm text-ink-2";
  const note = "border-l-2 pl-4 text-sm";

  return (
    <article>
      <p><Link href="/" className="rounded-sm text-sm text-ink-2 underline decoration-ink-3/60 underline-offset-4 hover:text-ink hover:decoration-ink">Back to the list</Link></p>

      <div className="mt-6 grid gap-10 lg:grid-cols-[minmax(0,1fr)_22.5rem] lg:gap-12">
        <div className="min-w-0">
          <h2 className="max-w-3xl font-serif text-[32px] font-normal leading-10 break-words">{e.subject || "(no subject)"}</h2>

          <dl className={`mt-3 flex flex-wrap items-center gap-y-1 ${meta} [&>div]:flex [&>div]:items-center [&>div:not(:last-child)]:after:mx-3 [&>div:not(:last-child)]:after:text-ink-3 [&>div:not(:last-child)]:after:content-["·"]`}>
            <div className="flex items-center gap-2">
              <dt className="sr-only">Status</dt>
              <dd className="flex items-center gap-2 text-ink" data-field="status">
                <span className={`size-2 rounded-full ${dot}`} aria-hidden="true" />
                {STATUS_LABEL[e.status]}
              </dd>
            </div>
            <div><dt className="sr-only">Sender</dt><dd className="break-all">{e.sender}</dd></div>
            <div><dt className="sr-only">Received</dt><dd className="tabular-nums">{formatReceived(e.receivedAt)}</dd></div>
            {e.category ? <div><dt className="sr-only">Category</dt><dd>{categoryLabel(e.category)}</dd></div> : null}
            {e.urgency ? <div><dt className="sr-only">Urgency</dt><dd>{`${urgencyLabel(e.urgency)} urgency`}</dd></div> : null}
          </dl>

          <section aria-label="Enquiry" className="mt-5 max-w-[640px]">
            <h3 className="text-[13px] text-ink-3">Enquiry</h3>
            <div className="mt-2 whitespace-pre-wrap break-words border-l-2 border-line pl-4 text-sm leading-5" data-field="body">{e.body}</div>
            {e.summary ? <p className="mt-2 text-[13px] text-ink-2"><span className="text-ink-3">Summary: </span>{e.summary}</p> : null}
          </section>

          {waiting && e.proposal ? (
            <section aria-label="Suggestion" className="card mt-6 max-w-[680px] p-4">
              <h3 className="text-sm font-medium">{e.proposalKind === "question" ? "Suggested: ask the sender" : "Suggested reply"}</h3>
              <div className="mt-2 whitespace-pre-wrap break-words font-serif text-base leading-7" data-field="proposal">{e.proposal}</div>
              {e.proposalNote ? <p className="mt-3 text-[13px] text-ink-2"><span className="text-ink-3">What it looked at: </span>{e.proposalNote}</p> : null}
              {e.proposalReasons?.length ? (
                <ul className="mt-2 list-disc pl-5 text-[13px] text-warn">
                  {e.proposalReasons.map((r, i) => <li key={i}>{r}</li>)}
                </ul>
              ) : null}
              <SuggestionForm action={approveSuggestionAction.bind(null, String(e.id))} openedAt={openedAt} send={send} />
              <p className="mt-2 text-[13px] text-ink-3">To change it first, use &ldquo;Edit the reply&rdquo;. Nothing is used until you approve it.</p>
            </section>
          ) : null}

          <section aria-label="Draft reply" className="mt-6">
            {waiting && e.proposal ? <h3 className="mb-2 text-[13px] text-ink-3">First draft, kept for comparison</h3> : null}
            {e.status === "failed" ? (
              <div className="flex h-40 max-w-[680px] items-center justify-center rounded-[4px] border border-dashed border-ink-3/60 text-sm text-ink-2">
                No draft was produced
              </div>
            ) : (
              <>
                <Letter
                  businessName={profile.name}
                  tagline={profile.tagline}
                  to={e.sender}
                  subject={e.subject}
                  body={letterText || "No draft."}
                  field={decided ? "final-reply" : "draft"}
                  muted={e.status === "rejected"}
                />
                {original ? (
                  <details className="mt-4 max-w-[680px] text-sm">
                    <summary className="cursor-pointer rounded-sm text-ink-2 hover:text-ink">Original draft</summary>
                    <div className="mt-3 whitespace-pre-wrap break-words font-serif text-base leading-7 text-ink-2" data-field="draft">{original}</div>
                  </details>
                ) : null}
                {e.sources?.length ? <SourceList sources={e.sources} entries={entries} /> : null}
              </>
            )}
          </section>
        </div>

        <div className="min-w-0 space-y-8 lg:sticky lg:top-6 lg:self-start">
          {e.status === "failed" ? (
            <div role="note" className={`${note} border-danger`}>
              <p className="font-medium text-danger">No draft was produced</p>
              <p className="mt-1">The assistant could not produce a draft for this enquiry. A person needs to reply to it directly.</p>
              {failureReason(e.reasons) ? <p className="mt-1" data-field="failure-reason">Reason: {failureReason(e.reasons)}</p> : null}
              <p className="mt-1">Nothing was drafted. Reply to this sender yourself, or delete this enquiry.</p>
            </div>
          ) : send && flags.length > 0 ? (
            <ClearChecks
              action={clearFlagsAction.bind(null, String(e.id))}
              flags={flags}
              flagsKey={flagsKey(flags)}
              clearedBy={cleared ? e.flagsClearedBy : null}
            />
          ) : e.needsPerson && !(decided && e.usedProposal) ? (
            <div role="note" className={`${note} border-warn`}>
              <p className="font-medium text-warn">{waiting && e.proposal ? "About the first draft" : "Check before approving"}</p>
              {e.reasons.length > 0 ? (
                <ol className="mt-2 list-decimal space-y-1 pl-5 marker:text-ink-3">
                  {e.reasons.map((r, i) => <li key={i} className="break-words">{r}</li>)}
                </ol>
              ) : (
                <p className="mt-1">A person must check this draft before it is used.</p>
              )}
            </div>
          ) : null}

          {e.draftHandoff === "failed" ? (
            <form action={retryDraftAction.bind(null, String(e.id))} className={`${note} border-danger`}>
              <p className="font-medium text-danger">Gmail draft failed</p>
              <p className="mt-1">The reply is approved, but n8n did not create the draft. Check n8n, then try again.</p>
              <button type="submit" className="btn btn-secondary mt-3">Retry Gmail draft</button>
            </form>
          ) : null}

          {attempts.length > 0 && !waiting ? (
            <SendPanel
              state={stateOf(attempts[0])}
              attempts={attempts.map((s) => ({
                id: s.id,
                label: sendLabel(s),
                error: stateOf(s) === "failed" || stateOf(s) === "unknown" ? sendError(s.errorCode) : null,
                time: formatReceived(s.time),
                by: s.sentBy,
                to: s.recipient,
                messageId: s.messageId,
              }))}
              retry={sending.on ? retrySendAction.bind(null, String(e.id)) : null}
              test={sending.on && sending.config.mode === "mock"}
              to={e.sender}
              subject={replySubject(e.subject)}
            />
          ) : null}

          {waiting && sending.problem ? (
            <p role="note" className={`${note} border-warn`}>Sending is off: {sending.problem}. Approving will not send the reply.</p>
          ) : null}

          {e.autoHeld ? <ShadowNote held={e.autoHeld} waiting={waiting} outcome={shadowOutcome(getDb(), e.id)} markWrong={decided ? markWrongAction.bind(null, String(e.id)) : null} /> : null}

          {waiting ? (
            <section aria-label="Decide">
              <h3 className="mb-3 text-sm font-medium">Your decision</h3>
              <ReviewForms
                actions={{
                  approve: approveAction.bind(null, String(e.id)),
                  edit: editAction.bind(null, String(e.id)),
                  reject: rejectAction.bind(null, String(e.id)),
                }}
                openedAt={openedAt}
                key={e.proposal ?? "draft"}
                draft={e.proposal ?? e.draft ?? ""}
                canApprove={Boolean(e.draft?.trim())}
                suggested={Boolean(e.proposal)}
                shadow={e.autoHeld?.length === 0}
                send={send}
              />
            </section>
          ) : e.status === "failed" ? null : (
            <section aria-label="Result">
              <h3 className="mb-3 text-sm font-medium">Result</h3>
              <dl className="card divide-y divide-line text-sm">
                <div className="flex min-h-8 items-center justify-between gap-4 px-5 py-1.5"><dt className="text-ink-2">Decision</dt><dd>{STATUS_LABEL[e.status]}</dd></div>
                {e.decidedAt !== null ? <div className="flex min-h-8 items-center justify-between gap-4 px-5 py-1.5"><dt className="text-ink-2">Decided</dt><dd className="tabular-nums">{formatReceived(e.decidedAt)}</dd></div> : null}
                {e.decidedBy ? <div className="flex min-h-8 items-center justify-between gap-4 px-5 py-1.5"><dt className="text-ink-2">Decided by</dt><dd>{e.decidedBy}</dd></div> : null}
                {e.reviewSeconds !== null ? <div className="flex min-h-8 items-center justify-between gap-4 px-5 py-1.5"><dt className="text-ink-2">Review time</dt><dd className="font-mono text-[13px] tabular-nums">{e.reviewSeconds} seconds</dd></div> : null}
                {e.rejectReason ? <div className="px-5 py-3"><dt className="text-ink-2">Rejected because</dt><dd className="mt-1 whitespace-pre-wrap break-words">{e.rejectReason}</dd></div> : null}
              </dl>
            </section>
          )}

          {quote ? (
            <QuoteCard key={JSON.stringify(quote.case.details)} view={quote} waiting={waiting} save={updateDetailsAction.bind(null, String(e.id))} outcome={outcomeAction.bind(null, String(e.id))} />
          ) : null}

          <details className="text-[13px]">
            <summary className="cursor-pointer rounded-sm text-ink-3 underline underline-offset-4 hover:text-ink">Delete this enquiry</summary>
            <div className="card mt-3 max-w-xl p-4">
              <DeleteForm action={deleteAction.bind(null, String(e.id))} />
            </div>
          </details>
        </div>
      </div>
    </article>
  );
}

export default function EnquiryPage(props: PageProps<"/enquiry/[id]">) {
  return (
    <Suspense fallback={<p role="status" className="text-sm text-ink-2">Loading enquiry</p>}>
      <Detail params={props.params} />
    </Suspense>
  );
}
