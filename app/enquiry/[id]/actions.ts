"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "../../../db/client";
import { getEnquiry } from "../../../db/queries";
import { loadBusinessMd } from "../../../lib/business-facts";
import { markWrong } from "../../../lib/auto-record";
import { setOutcome, updateDetails } from "../../../lib/cases";
import {
  approveEnquiry,
  deleteOne,
  editThenApprove,
  parseId,
  rejectEnquiry,
  type ActionResult,
  type FormState,
} from "../../../lib/review-actions";
import { requireOwner } from "../../../lib/session";
import { afterApproval } from "../../../lib/after-approval";
import type { NotifyResult } from "../../../lib/notify-approval";
import { sendStatus } from "../../../config";
import { clearFlags } from "../../../lib/send/flags";
import { latestSend } from "../../../lib/send/records";
import { approveAndSend, retrySend, type ReplyChoice } from "../../../lib/send/service";

// Thin wrappers: all logic and validation is in lib/review-actions.ts (tested).
// Each returns {error} for the form to show, or redirects to the list on success.
// The database work runs inside try/catch so a storage error becomes a message on the
// form instead of an error page. redirect() throws, so it stays OUTSIDE any try/catch.
// The list page reads the database per request (connection() in a Suspense boundary),
// so it is never stale; revalidatePath additionally clears the client router cache for
// "/" and for this enquiry's page so counts and status are fresh.
// Docs: app/api-reference/functions/revalidatePath.md, redirect.md.
// Not exported: a "use server" file may only export async functions.
const SAVE_FAILED = "Something went wrong while saving. Please try again; if it keeps happening, reload the page.";

function finish(rawId: string, result: ActionResult, notice?: NotifyResult): FormState {
  if (!result.ok) return { error: result.error };
  revalidatePath("/");
  const id = parseId(rawId);
  if (id !== null) revalidatePath(`/enquiry/${id}`);
  // The approval is saved either way. If n8n could not be told, the list page shows a warning.
  redirect(notice && !notice.ok ? "/?notice=n8n-failed" : "/");
}

function factsOrNull(): string | null {
  try {
    return loadBusinessMd();
  } catch {
    return null;
  }
}

/** The page offered to send (it put `shown` in the form), or sending is on now. Either way the send path decides. */
const isSend = (form: FormData) => form.has("shown") || sendStatus().on;

/**
 * Approve and send. With SEND_MODE off this is never reached from a normal page. Returns to the
 * enquiry page, which reads the outcome from the send record, so a failed send cannot look sent.
 */
async function approveBySending(rawId: string, form: FormData, choice: ReplyChoice): Promise<FormState> {
  const by = await requireOwner();
  // A refused edit gives the typed text back, so it is not lost.
  const typed = choice.kind === "edit" && typeof choice.text === "string" ? { finalReply: choice.text } : {};
  let result: ActionResult;
  try {
    result = await approveAndSend(getDb(), rawId, choice, { by, shown: form.get("shown"), openedAt: form.get("openedAt") }, { facts: factsOrNull() });
  } catch {
    console.error("approve and send failed: storage error");
    return { error: "Something went wrong. Reload the page to see whether the reply was approved or sent before you try again.", ...typed };
  }
  if (!result.ok) return { error: result.error, ...typed };
  return backToEnquiry(rawId);
}

function backToEnquiry(rawId: string): never {
  const id = parseId(rawId);
  revalidatePath("/");
  revalidatePath(`/enquiry/${id}`);
  redirect(`/enquiry/${id}`);
}

const text = (f: FormData, k: string) => f.get(k);

/** Run the database work; a thrown error becomes a form error. Returns the finished state. */
async function guarded(
  rawId: string,
  work: (who: string | null) => Promise<{ result: ActionResult; notice?: NotifyResult }>,
): Promise<FormState> {
  const who = await requireOwner(); // every action checks the sign-in itself; redirect() throws, so it sits outside the try
  let done: { result: ActionResult; notice?: NotifyResult };
  try {
    done = await work(who);
  } catch {
    console.error("review action failed: storage error");
    return { error: SAVE_FAILED };
  }
  return finish(rawId, done.result, done.notice);
}

export async function approveAction(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  if (isSend(form)) return approveBySending(id, form, { kind: "draft" });
  return guarded(id, async (by) => {
    const db = getDb();
    const result = approveEnquiry(db, id, { openedAt: text(form, "openedAt"), by });
    return { result, notice: result.ok ? await afterApproval(db, id) : undefined };
  });
}

export async function editAction(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  if (isSend(form)) return approveBySending(id, form, { kind: "edit", text: text(form, "finalReply"), wordingOnly: text(form, "wordingOnly") === "yes" });
  return guarded(id, async (by) => {
    const db = getDb();
    const result = editThenApprove(db, id, text(form, "finalReply"), { openedAt: text(form, "openedAt"), by, wordingOnly: text(form, "wordingOnly") === "yes" });
    return { result, notice: result.ok ? await afterApproval(db, id) : undefined };
  });
}

export async function rejectAction(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  return guarded(id, async (by) => ({
    result: rejectEnquiry(getDb(), id, text(form, "reason"), { openedAt: text(form, "openedAt"), by }),
  }));
}

export async function deleteAction(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  return guarded(id, async () => ({ result: deleteOne(getDb(), id, text(form, "confirm")) }));
}

export async function retryDraftAction(id: string): Promise<void> {
  await requireOwner();
  const n = parseId(id);
  // A reply with a send record never also gets a draft: pressing Send on it would send twice.
  if (n !== null && latestSend(getDb(), n)) redirect(`/enquiry/${n}`);
  const notice = await afterApproval(getDb(), id);
  revalidatePath("/");
  if (n !== null) revalidatePath(`/enquiry/${n}`);
  redirect(notice.ok ? "/" : "/?notice=n8n-failed");
}

/** The suggestion is read from the database, never from the form. */
export async function approveSuggestionAction(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  if (isSend(form)) return approveBySending(id, form, { kind: "suggestion" });
  return guarded(id, async (by) => {
    const db = getDb();
    const n = parseId(id);
    const proposal = n === null ? null : getEnquiry(db, n)?.proposal;
    const result = editThenApprove(db, id, proposal ?? "", { openedAt: text(form, "openedAt"), by });
    return { result, notice: result.ok ? await afterApproval(db, id) : undefined };
  });
}

export async function updateDetailsAction(id: string, form: FormData): Promise<void> {
  await requireOwner();
  const n = parseId(id);
  if (n === null) return;
  updateDetails(getDb(), n, Object.fromEntries(form), loadBusinessMd());
  revalidatePath(`/enquiry/${n}`);
}

export async function outcomeAction(id: string, form: FormData): Promise<void> {
  await requireOwner();
  const n = parseId(id);
  if (n === null) return;
  const db = getDb();
  const caseId = getEnquiry(db, n)?.caseId;
  if (caseId) setOutcome(db, caseId, String(form.get("outcome") ?? ""));
  revalidatePath("/");
  revalidatePath(`/enquiry/${n}`);
}

/** Only for a reply a person already approved for sending, after an attempt that did not go out. */
export async function retrySendAction(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  const by = await requireOwner();
  let result: ActionResult;
  try {
    result = await retrySend(getDb(), id, { by, checkedSent: form.get("checkedSent") === "yes", mode: form.get("mode") }, { facts: factsOrNull() });
  } catch {
    console.error("send retry failed: storage error");
    return { error: "Something went wrong. Reload the page to see whether the reply was sent before you try again." };
  }
  if (!result.ok) return { error: result.error };
  return backToEnquiry(id);
}

/** The reply went out and was wrong: its category stops sending automatically at once. */
export async function markWrongAction(id: string, _prev: FormState, _form: FormData): Promise<FormState> {
  void _form;
  const by = await requireOwner();
  let result: ActionResult;
  try {
    result = markWrong(getDb(), id, { by });
  } catch {
    console.error("marking a reply wrong failed: storage error");
    return { error: SAVE_FAILED };
  }
  if (!result.ok) return { error: result.error };
  revalidatePath("/auto");
  revalidatePath(`/enquiry/${parseId(id)}`);
  return { error: null };
}

export async function clearFlagsAction(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  const by = await requireOwner();
  let result: ActionResult;
  try {
    result = clearFlags(getDb(), id, form.get("flags"), by, factsOrNull());
  } catch {
    console.error("clearing checks failed: storage error");
    return { error: SAVE_FAILED };
  }
  if (!result.ok) return { error: result.error };
  revalidatePath(`/enquiry/${parseId(id)}`);
  return { error: null };
}
