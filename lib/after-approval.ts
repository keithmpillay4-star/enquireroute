import type { Db } from "../db/client";
import { getEnquiry, setDraftHandoff } from "../db/queries";
import { notifyApproval, type NotifyOptions, type NotifyResult } from "./notify-approval";
import { isSingleEmail } from "./email-address";
import { parseId } from "./review-actions";
import { loadBusinessMd } from "./business-facts";
import { noteReply } from "./cases";

export function replySubject(subject: string): string {
  const s = subject.replace(/[\r\n]+/g, " ").trim();
  return /^re\s*:/i.test(s) ? s : `Re: ${s}`;
}

/**
 * Called after an enquiry is approved or edited-and-approved (decision D4).
 * Sends {to, subject, reply} to the n8n approval webhook, which creates a Gmail DRAFT.
 * Never throws and never undoes the approval; the result tells the page whether to
 * show a warning. The outcome is stored (draft_handoff) so a failed draft can be retried.
 * Logs only the id and an error code, never enquiry text.
 */
export async function afterApproval(db: Db, rawId: unknown, opts: NotifyOptions = {}): Promise<NotifyResult> {
  try {
    const id = parseId(rawId);
    const row = id === null ? undefined : getEnquiry(db, id);
    if (!row || !row.finalReply) return { ok: true, skipped: true };
    try {
      noteReply(db, row, loadBusinessMd());
    } catch {
      console.warn(`case update failed: enquiry=${row.id}`);
    }
    if (!isSingleEmail(row.sender)) {
      console.warn(`approval notice skipped: enquiry=${row.id} code=bad_recipient`);
      setDraftHandoff(db, row.id, "failed");
      return { ok: false, error_code: "bad_recipient" };
    }
    const result = await notifyApproval(
      { to: row.sender.trim(), subject: replySubject(row.subject), reply: row.finalReply, thread_id: row.threadId ?? undefined },
      opts,
    );
    if (!result.ok) setDraftHandoff(db, row.id, "failed");
    else if (!result.skipped) setDraftHandoff(db, row.id, "ok");
    if (!result.ok) console.warn(`approval notice failed: enquiry=${row.id} code=${result.error_code}`);
    return result;
  } catch {
    return { ok: false, error_code: "network_error" };
  }
}
