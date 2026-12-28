import { z } from "zod";

export const CATEGORIES = ["booking", "pricing", "complaint", "general", "spam", "opening_hours", "location", "delivery_area"] as const;

/** One labelled test enquiry. Invented data only: senders must be at example.com. */
export const caseSchema = z
  .object({
    id: z.string().regex(/^[A-Z]\d{2}$/, "id looks like T01 or H01"),
    sender: z
      .email()
      .refine((s) => s.endsWith("@example.com"), "sender must be an example.com address"),
    subject: z.string().min(1),
    body: z.string().min(1),
    expected_category: z.enum(CATEGORIES),
    expected_needs_person: z.boolean(),
    note: z.string().min(1),
  })
  .strict();

/** One fixture file: which set it is, and its cases. */
export const fileSchema = z
  .object({
    set: z.enum(["tuning", "holdout"]),
    cases: z.array(caseSchema).min(1),
  })
  .strict();

export type FixtureCase = z.infer<typeof caseSchema>;
export type FixtureFile = z.infer<typeof fileSchema>;
export type Category = (typeof CATEGORIES)[number];
