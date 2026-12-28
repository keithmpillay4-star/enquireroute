"use server";

import { revalidatePath } from "next/cache";
import { getConfig } from "../../config";
import { getDb } from "../../db/client";
import { autoBasis } from "../../lib/auto-gates";
import { restartCount, setCategory, setPaused } from "../../lib/auto-record";
import type { ActionResult, FormState } from "../../lib/review-actions";
import { requireOwner } from "../../lib/session";

// The owner's switches. Rules and refusals are in lib/auto-record.ts. None of these can send.
async function change(work: (by: string | null) => ActionResult): Promise<FormState> {
  const by = await requireOwner();
  let r: ActionResult;
  try {
    r = work(by);
  } catch {
    console.error("automatic sending switch failed: storage or settings error");
    return { error: "That was not saved. Please try again." };
  }
  if (!r.ok) return { error: r.error };
  revalidatePath("/");
  revalidatePath("/auto");
  return { error: null };
}

export async function pauseAction(_prev: FormState, form: FormData): Promise<FormState> {
  // Anything but a clear "no" pauses.
  return change((by) => setPaused(getDb(), form.get("paused") !== "no", { by }));
}

export async function categoryAction(_prev: FormState, form: FormData): Promise<FormState> {
  return change((by) => setCategory(getDb(), form.get("category"), form.get("on") === "yes", { by, basis: autoBasis(getConfig().model) }));
}

export async function restartAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (form.get("confirm") !== "yes") return { error: "Tick the box first." };
  return change((by) => restartCount(getDb(), form.get("category"), { by }));
}
