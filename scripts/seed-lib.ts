import { and, eq } from "drizzle-orm";
import { getConfig } from "../config";
import type { Db } from "../db/client";
import { enquiries } from "../db/schema";
import { enquiryBodySchema, processEnquiry } from "../lib/triage-service";

export type SeedCase = { sender: string; subject: string; body: string };

/** Seeding must never spend money: refuse AI_MODE=real (a bad AI_MODE is refused too). Returns an error message, or null when safe. */
export function seedModeProblem(env: Record<string, string | undefined>): string | null {
  const mode = (env.AI_MODE ?? "mock").trim().toLowerCase();
  if (mode === "mock") return null;
  return mode === "real"
    ? "Seed refused: AI_MODE=real would spend money on the AI service. Seeding always uses the free mock classifier. Run it with AI_MODE=mock (or unset)."
    : `Seed refused: AI_MODE must be "mock" for seeding (it is "${mode}").`;
}

/**
 * Put each case that is not already there (same sender and subject) through the real
 * triage pipeline in MOCK mode, so the rows have a category, urgency, draft, flags and
 * reasons, and each leaves an ai_calls row. Oldest first, one minute apart.
 * Safe to run twice: existing cases are skipped.
 */
export async function seedCases(
  db: Db,
  cases: SeedCase[],
  businessMd: string,
  now: number = Date.now(),
): Promise<{ inserted: number; skipped: number }> {
  const config = getConfig({ AI_MODE: "mock" });
  let inserted = 0;
  let skipped = 0;
  for (const [i, c] of cases.entries()) {
    const existing = db
      .select({ id: enquiries.id })
      .from(enquiries)
      .where(and(eq(enquiries.sender, c.sender), eq(enquiries.subject, c.subject)))
      .get();
    if (existing) {
      skipped += 1;
      continue;
    }
    await processEnquiry({ db, businessMd, config, notify: async () => ({ ok: true, skipped: true }), research: async () => false }, enquiryBodySchema.parse(c), {
      receivedAt: now - (cases.length - i) * 60_000,
    });
    inserted += 1;
  }
  return { inserted, skipped };
}
