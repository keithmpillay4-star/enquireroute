"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "../db/client";
import { requireOwner } from "../lib/session";
import { rejectAllSpam } from "../lib/spam";
import { deleteAll, type ActionResult, type FormState } from "../lib/review-actions";

/** Delete every enquiry (POPIA / SPEC data page). Requires the "I understand" checkbox. */
export async function deleteAllAction(_prev: FormState, form: FormData): Promise<FormState> {
  await requireOwner();
  let r: ActionResult & { deleted?: number };
  try {
    r = deleteAll(getDb(), form.get("confirm"));
  } catch {
    console.error("delete all failed: storage error");
    return { error: "Something went wrong while deleting. Please try again." };
  }
  if (!r.ok) return { error: r.error };
  revalidatePath("/");
  return { error: null, message: `Deleted ${r.deleted ?? 0} enquiries.` };
}

/** Reject every pending spam enquiry (never one that was flagged for a person). */
export async function rejectSpamAction(): Promise<FormState> {
  const who = await requireOwner();
  let n: number;
  try {
    n = rejectAllSpam(getDb(), Date.now(), who);
  } catch {
    console.error("bulk spam reject failed: storage error");
    return { error: "Something went wrong while rejecting. Please try again." };
  }
  revalidatePath("/");
  return { error: null, message: `Rejected ${n} spam ${n === 1 ? "enquiry" : "enquiries"}.` };
}

