export const PLACEHOLDER_SECRET = "change-me";
export const MIN_SECRET_LENGTH = 32;

/** The trimmed secret if it is usable (not blank, not the placeholder, at least 32 chars), else undefined. */
export function usableSecret(raw: string | undefined): string | undefined {
  const s = raw?.trim();
  if (!s || s === PLACEHOLDER_SECRET || s.length < MIN_SECRET_LENGTH) return undefined;
  return s;
}
