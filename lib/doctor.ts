/**
 * `npm run doctor`: checks the setup and says what to fix. Pure logic with injected inputs, so it is
 * testable. It never prints a secret, a key, a hash or any enquiry text: only whether things are set.
 */
import { MIN_SECRET_LENGTH, PLACEHOLDER_SECRET, usableSecret } from "./desk-secret";
import { authEnabled, extraHosts } from "./session-config";
import { profileFrom } from "./profile";
import { retentionDays } from "./retention";
import { autoStatus, sendStatus } from "../config";

export type Level = "ok" | "warn" | "fail";
export type Finding = { level: Level; text: string };

export type DoctorInput = {
  env: Partial<NodeJS.ProcessEnv>;
  nodeVersion: string;
  envLocalExists: boolean;
  /** Text of the business file, or null when it cannot be read. */
  businessFile: string | null;
  /** Table names in the database, or null when the database cannot be opened. */
  dbTables: string[] | null;
  /** True/false when n8n answered or not; null when it was not checked. */
  n8nReachable: boolean | null;
};

const REQUIRED_TABLES = ["enquiries", "ai_calls", "sessions", "login_attempts", "users", "sends", "shadow", "auto_switches"];

export function diagnose(i: DoctorInput): Finding[] {
  const out: Finding[] = [];
  const add = (level: Level, text: string) => out.push({ level, text });
  const e = i.env;

  const major = Number(i.nodeVersion.replace(/^v/, "").split(".")[0]);
  if (major >= 20) add("ok", `Node ${i.nodeVersion}.`);
  else add("fail", `Node ${i.nodeVersion} is too old. Use Node 20 or newer (22 is tested).`);

  if (i.envLocalExists) add("ok", ".env.local found.");
  else add("warn", ".env.local not found. Copy .env.example to .env.local and fill it in.");

  const secret = e.DESK_SECRET?.trim();
  if (usableSecret(e.DESK_SECRET)) add("ok", "DESK_SECRET is set and long enough.");
  else if (!secret || secret === PLACEHOLDER_SECRET) {
    add("fail", `DESK_SECRET is missing or still "${PLACEHOLDER_SECRET}". Set a random value of at least ${MIN_SECRET_LENGTH} characters.`);
  } else add("fail", `DESK_SECRET is shorter than ${MIN_SECRET_LENGTH} characters.`);

  const mode = (e.AI_MODE ?? "mock").trim();
  if (mode === "mock") add("ok", "AI mode is mock (keyword rules, free). Use real mode for real replies.");
  else if (mode === "real") {
    if (e.ANTHROPIC_API_KEY?.trim()) add("ok", "AI mode is real and an API key is set (not shown). Real mode costs money per enquiry.");
    else add("fail", "AI mode is real but ANTHROPIC_API_KEY is not set.");
  } else add("fail", `AI_MODE must be "mock" or "real", not "${mode.slice(0, 20)}".`);

  if (i.businessFile === null) add("fail", "The business file (business.md, or BUSINESS_FILE) cannot be read.");
  else {
    const p = profileFrom(i.businessFile);
    if (p.name === "Your Business") add("warn", "business.md has no front matter name. Add a --- block with name, tagline and sign_off at the top.");
    else add("ok", `Business profile found: ${p.name}.`);
  }

  if (i.dbTables === null) add("fail", "The database cannot be opened. Check DB_PATH, then run npm run db:migrate.");
  else {
    const missing = REQUIRED_TABLES.filter((t) => !i.dbTables?.includes(t));
    if (missing.length === 0) add("ok", "Database is set up.");
    else add("fail", `Database is missing: ${missing.join(", ")}. Run npm run db:migrate.`);
  }

  const hosts = extraHosts(e);
  if (authEnabled(e)) {
    const hash = (e.OWNER_PASSWORD_HASH ?? "").trim();
    const parts = hash.split(":");
    if (hash && !(parts.length === 6 && parts[0] === "scrypt")) {
      add("fail", "OWNER_PASSWORD_HASH is not a valid hash. Run npm run set-password and paste the whole line.");
    } else if (e.REQUIRE_LOGIN === "1" && !hash) {
      add("ok", "Sign-in is required. Accounts live in the database: npm run user -- list shows them (add one with npm run user -- add <name>).");
    } else {
      add("ok", "Owner password is set. Every page needs a sign-in (user name: owner).");
    }
  } else if (hosts.length > 0) {
    add("fail", "ALLOWED_HOSTS is set but sign-in is off. The app will refuse to serve those hosts. Add an account with npm run user -- add <name> and set REQUIRE_LOGIN=1.");
  } else {
    add("warn", "Sign-in is off: fine on your own computer only. Run npm run user -- add <name> and set REQUIRE_LOGIN=1 before putting this anywhere else.");
  }
  if (hosts.length > 0 && e.COOKIE_SECURE !== "1") {
    add("warn", "ALLOWED_HOSTS is set but COOKIE_SECURE is not 1. Serve over HTTPS and set COOKIE_SECURE=1.");
  }

  const sending = sendStatus(e);
  if (sending.problem) add("fail", `${sending.problem}. Until then sending is off.`);
  else if (!sending.on) add("ok", "Sending is off: approved replies are not sent from the app.");
  else if (sending.config.mode === "mock") add("ok", "SEND_MODE is mock: approving records a test send. No email leaves.");
  else add("warn", `SEND_MODE is gmail: approving a reply emails the customer, at most ${sending.config.maxPerHour} an hour.`);

  const auto = autoStatus(e);
  if (auto.problem) add("fail", `${auto.problem}. Until then automatic sending is off.`);
  else if (!auto.on) add("ok", "Automatic sending is off: a person approves every reply.");
  else add("warn", `AUTO_SEND is on: a category you switch on in the app is answered with no person, at most ${auto.config.maxPerCategoryPerDay} a day each and ${auto.config.maxPerDay} in all.`);

  const days = retentionDays(e);
  if (days > 0) add("ok", `Enquiries are deleted after ${days} days.`);
  else add("warn", "RETENTION_DAYS is off: enquiries are kept until you delete them.");

  if (e.N8N_APPROVAL_URL?.trim()) {
    if (i.n8nReachable === true) add("ok", "n8n answered at N8N_APPROVAL_URL's address.");
    else if (i.n8nReachable === false) add("warn", "n8n did not answer. Approvals will show a warning until it is running and the workflows are published.");
  } else add("ok", "N8N_APPROVAL_URL is not set: approvals are recorded but no Gmail draft is made.");

  return out;
}

export function exitCode(findings: Finding[]): number {
  return findings.some((f) => f.level === "fail") ? 1 : 0;
}
