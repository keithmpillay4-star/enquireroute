/**
 * Checks your setup. Run: npm run doctor
 * Reads .env.local the same way the other scripts do. Prints findings only, never a secret.
 */
import { existsSync, readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { diagnose, exitCode, type Finding } from "../lib/doctor";
import { loadEnvLocal } from "../lib/load-env";

const loaded = loadEnvLocal();

function readBusiness(): string | null {
  try {
    return readFileSync(process.env.BUSINESS_FILE ?? "./business.md", "utf8");
  } catch {
    return null;
  }
}

function readTables(): string[] | null {
  const path = process.env.DB_PATH ?? "./enquireroute.db";
  if (!existsSync(path)) return null;
  try {
    const db = new Database(path, { readonly: true, fileMustExist: true });
    const rows = db.prepare("select name from sqlite_master where type = 'table'").all() as { name: string }[];
    db.close();
    return rows.map((r) => r.name);
  } catch {
    return null;
  }
}

async function n8nUp(): Promise<boolean | null> {
  const url = process.env.N8N_APPROVAL_URL?.trim();
  if (!url) return null;
  try {
    const origin = new URL(url).origin;
    await fetch(origin, { method: "HEAD", signal: AbortSignal.timeout(3000) });
    return true; // any HTTP answer means n8n is listening
  } catch {
    return false;
  }
}

async function main() {
  const findings: Finding[] = diagnose({
    env: process.env,
    nodeVersion: process.version,
    envLocalExists: loaded,
    businessFile: readBusiness(),
    dbTables: readTables(),
    n8nReachable: await n8nUp(),
  });
  const mark = { ok: "OK  ", warn: "WARN", fail: "FAIL" } as const;
  for (const f of findings) console.log(`${mark[f.level]}  ${f.text}`);
  const fails = findings.filter((f) => f.level === "fail").length;
  const warns = findings.filter((f) => f.level === "warn").length;
  console.log(`\n${fails} problem(s), ${warns} warning(s).`);
  process.exit(exitCode(findings));
}

main();
