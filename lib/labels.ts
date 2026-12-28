import type { Enquiry } from "../db/schema";

/** Owner-facing words, defined once and used by the list, the detail page and the counts. */
export const STATUS_LABEL: Record<Enquiry["status"], string> = {
  waiting: "Waiting",
  approved: "Approved",
  edited: "Edited",
  rejected: "Rejected",
  failed: "Failed",
};

// Every status is a written label. Tone only reinforces it: waiting is warm, failed is red,
// approved and edited are faintly green, rejected stays neutral.
export const STATUS_TONE: Record<Enquiry["status"], string> = {
  waiting: "tag-warn",
  approved: "tag-ok",
  edited: "tag-ok",
  rejected: "",
  failed: "tag-danger",
};

export const CATEGORY_LABEL: Record<string, string> = {
  booking: "Booking",
  pricing: "Pricing",
  complaint: "Complaint",
  general: "General",
  spam: "Spam",
  opening_hours: "Opening hours",
  location: "Location",
  delivery_area: "Delivery area",
};

export const URGENCY_LABEL: Record<string, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
};

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function categoryLabel(v: string | null): string {
  return v ? (CATEGORY_LABEL[v] ?? capitalise(v)) : "-";
}

export function urgencyLabel(v: string | null): string {
  return v ? (URGENCY_LABEL[v] ?? capitalise(v)) : "-";
}

const ERROR_LABEL: Record<string, string> = {
  no_key: "No API key",
  bad_config: "Configuration error",
  timeout: "Timed out",
  invalid_output: "Bad output",
  truncated: "Cut off",
  refused: "Refused",
  api_error: "API error",
  unexpected: "Unexpected error",
  booking_read_failed: "Booking details not read",
  review_failed: "Second check gave no answer",
};

/** Error code to plain words; an unknown code is shown as it is. */
export function errorLabel(code: string | null): string {
  if (!code) return "Unknown error";
  return ERROR_LABEL[code] ?? code;
}

/**
 * Plain-words reason for a failed enquiry. The stored reason looks like "AI step failed (no_key)";
 * only the code is read from it and mapped to its label. Anything else gives null.
 */
export function failureReason(reasons: string[]): string | null {
  for (const r of reasons) {
    const m = /^AI step failed \(([a-z_]+)\)$/.exec(r);
    if (m) return errorLabel(m[1]);
    // Inbox mail kept without an AI call (lib/triage-service.ts UNADDRESSABLE_REASON).
    if (r.startsWith("The sender's address could not be read")) return "The sender's address could not be read. Answer it from Gmail.";
  }
  return null;
}
