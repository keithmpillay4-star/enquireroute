/**
 * Recorded model answers for the sample enquiries, so demo mode shows what the real model said
 * instead of an imitation. Made with `npm run record` (costs money, run once) and committed.
 *
 * A recording is used only when the subject and body match (ignoring differences in spacing) AND business.md still names the same business, so another
 * business never sees the sample venue's answers. The answers still go through every check a live
 * answer goes through. Set MOCK_REPLAY=0 to switch replay off (the eval does, so a "mock" score
 * never reports the real model's answers).
 */
import { createHash } from "node:crypto";
import recorded from "./recorded.json";
import type { EnquiryInput } from "./prompt";
import { triageResultSchema, type TriageResult } from "./schema";
import { loadProfile } from "../lib/profile";

export function recordingKey(e: Pick<EnquiryInput, "subject" | "body">): string {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  return createHash("sha256").update(`${norm(e.subject)}\n${norm(e.body)}`).digest("hex");
}

export function findRecorded(
  e: EnquiryInput,
  env: Partial<NodeJS.ProcessEnv> = process.env,
  business: string = loadProfile().name,
): TriageResult | null {
  if (env.MOCK_REPLAY === "0" || business !== recorded.business) return null;
  const hit = (recorded.answers as { key: string; result: unknown }[]).find((a) => a.key === recordingKey(e));
  if (!hit) return null;
  const parsed = triageResultSchema.safeParse(hit.result);
  return parsed.success ? parsed.data : null;
}
