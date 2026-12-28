import { z } from "zod";

/**
 * Defined once here. fixtures/schema.ts has its own copy; ai/client.test.ts asserts they agree.
 * opening_hours, location and delivery_area are narrow on purpose: they are the only categories that
 * can ever be sent automatically (lib/auto-gates.ts), so they hold plain questions and nothing else.
 */
export const CATEGORIES = ["booking", "pricing", "complaint", "general", "spam", "opening_hours", "location", "delivery_area"] as const;
export const URGENCIES = ["low", "normal", "high"] as const;

/** One sentence of the draft and the knowledge entries it rests on. Code checks every one (grounding/sources.ts). */
export const claimSchema = z.object({
  sentence: z.string().describe("One sentence of draft_reply, copied exactly."),
  entry_ids: z.array(z.string()).describe("Ids of the business facts entries that say this."),
});
export type Claim = z.infer<typeof claimSchema>;

/** What the model must return. Plain object of simple types, so structured outputs accepts it. */
export const triageResultSchema = z.object({
  category: z.enum(CATEGORIES),
  urgency: z.enum(URGENCIES),
  summary: z.string().describe("One or two sentences saying what the sender wants."),
  missing_facts: z
    .array(z.string())
    .describe(
      "Each thing the sender asked that the business facts do not answer, as a short phrase. Empty if none.",
    ),
  exact_reply_id: z
    .string()
    .nullable()
    .describe("Id of the exact reply that fully answers everything asked, or null."),
  draft_reply: z.string().describe("A reply for a person to review. Empty for spam."),
  claims: z.array(claimSchema).describe("One item for every sentence of draft_reply that states a fact about the business."),
  facts_answer_question: z
    .boolean()
    .describe("True only if the business facts fully answer what was asked."),
});

/**
 * `claims` is null only for an answer that never had sources: the demo's keyword rules, and the
 * recordings made before sources existed. Such a reply can never be sent automatically.
 */
export type TriageResult = Omit<z.infer<typeof triageResultSchema>, "claims"> & { claims: Claim[] | null };
export type TriageCategory = (typeof CATEGORIES)[number];
export type TriageUrgency = (typeof URGENCIES)[number];
