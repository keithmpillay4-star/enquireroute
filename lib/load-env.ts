import { existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Load `.env.local` into process.env. Used by the scripts and drizzle.config.ts so they
 * read settings the same way the app does. A missing file is fine, and a variable that is
 * already set (for example in the shell) is never overridden: process.loadEnvFile keeps it.
 * `file` defaults to .env.local in the current directory (the repo root for npm scripts).
 */
export function loadEnvLocal(file: string = resolve(process.cwd(), ".env.local")): boolean {
  if (!existsSync(file)) return false;
  process.loadEnvFile(file);
  return true;
}
