import { z } from "zod";

/** Defined once here. fixtures/schema.ts has its own copy; ai/schema.test.ts asserts they agree. */
export const CATEGORIES = ["booking", "pricing", "complaint", "general", "spam"] as const;
export const URGENCIES = ["low", "normal", "high"] as const;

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
  draft_reply: z.string().describe("A reply for a person to review. Empty for spam."),
  facts_answer_question: z
    .boolean()
    .describe("True only if the business facts fully answer what was asked."),
});

export type TriageResult = z.infer<typeof triageResultSchema>;
export type TriageCategory = (typeof CATEGORIES)[number];
export type TriageUrgency = (typeof URGENCIES)[number];
