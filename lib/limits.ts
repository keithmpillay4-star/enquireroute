/**
 * Size limits shared by the forms (maxLength) and the server checks.
 * Client-safe: no imports, so a "use client" component can use it.
 */
export const MAX_BODY_CHARS = 10_000;
export const MAX_REPLY_CHARS = 10_000;
export const MAX_REASON_CHARS = 1_000;
/** Longest review time we will record: a page left open overnight is not "review time". */
export const MAX_REVIEW_SECONDS = 24 * 60 * 60;
