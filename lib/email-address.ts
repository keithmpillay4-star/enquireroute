import { z } from "zod";

/** Exactly one plain email address: no list separators, display-name syntax, quotes or line breaks. */
export const singleEmailSchema = z
  .string()
  .trim()
  .max(320)
  .refine((s) => !/[,;<>"\r\n]/.test(s), "must be a single address")
  .pipe(z.email());

export function isSingleEmail(value: string): boolean {
  return singleEmailSchema.safeParse(value).success;
}

/** A plain Message-ID header value: "<left@right>", printable ASCII, no spaces or line breaks. */
export function isMessageId(value: string): boolean {
  return value.length <= 500 && /^<[!-;=?-~]+@[!-;=?-~]+>$/.test(value);
}
