/**
 * Password hashing with Node's built-in scrypt (no extra dependency).
 *
 * Stored form: scrypt:<N>:<r>:<p>:<salt base64>:<hash base64>. (Colons, not dollar signs: Next's .env loader expands "$32768" to nothing.) The cost settings travel with the
 * hash, so they can be raised later without breaking old hashes. N=2^15, r=8, p=1 uses about
 * 32 MiB and roughly 100 ms per check, which is what OWASP suggests for scrypt.
 */
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

export const MIN_PASSWORD_LENGTH = 12;
const N = 2 ** 15;
const R = 8;
const P = 1;
const KEY_LEN = 64;
const MAXMEM = 128 * 1024 * 1024;

function derive(password: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, KEY_LEN, { N: n, r, p, maxmem: MAXMEM }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`The password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  const salt = randomBytes(16);
  const key = await derive(password, salt, N, R, P);
  return `scrypt:${N}:${R}:${P}:${salt.toString("base64")}:${key.toString("base64")}`;
}

/** True only for a well-formed hash that matches. Any malformed hash gives false, never a throw. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.trim().split(":");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [n, r, p] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  // Refuse absurd costs from a tampered value: this would otherwise be a memory/CPU bomb.
  if (![n, r, p].every(Number.isInteger) || n < 2 ** 14 || n > 2 ** 17 || r < 1 || r > 16 || p < 1 || p > 4) return false;
  const salt = Buffer.from(parts[4], "base64");
  const want = Buffer.from(parts[5], "base64");
  if (salt.length < 8 || want.length !== KEY_LEN) return false;
  try {
    const got = await derive(password, salt, n, r, p);
    return timingSafeEqual(got, want);
  } catch {
    return false;
  }
}
