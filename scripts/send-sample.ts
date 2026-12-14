/**
 * Sends the first N fixture enquiries to the intake webhook (or straight to
 * /api/triage with --direct), so the demo needs no real inbox.
 *
 * Only sender, subject and body are sent. Expected labels and notes stay here.
 * Prints one line per send: the fixture id and the HTTP status. No response bodies.
 *
 * Usage:
 *   npm run send-sample -- 3                  first 3 tuning cases to N8N_INTAKE_URL
 *   npm run send-sample -- 1 --set holdout    first holdout case
 *   npm run send-sample -- 1 --direct         straight to http://127.0.0.1:3000/api/triage
 *   npm run send-sample -- 2 --url <url>      override the target URL
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileSchema } from "../fixtures/schema";
import { loadEnvLocal } from "../lib/load-env";
import {
  buildPayload,
  isConnectionRefused,
  parseArgs,
  resolveTarget,
  selectCases,
  UsageError,
} from "./send-sample-lib";

const root = join(__dirname, "..");
const SEND_DELAY_MS = 400;
const TIMEOUT_MS = 15_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main(): Promise<number> {
  // .env.local fills in anything the shell has not set (the shell wins).
  loadEnvLocal();

  let options: ReturnType<typeof parseArgs>;
  let target: ReturnType<typeof resolveTarget>;
  try {
    options = parseArgs(process.argv.slice(2));
    target = resolveTarget(options, process.env);
  } catch (err) {
    if (err instanceof UsageError) {
      console.error(err.message);
      return 2;
    }
    throw err;
  }

  const file = fileSchema.parse(
    JSON.parse(readFileSync(join(root, "fixtures", `enquiries.${options.set}.json`), "utf8")),
  );
  const cases = selectCases(file.cases, options.count);
  console.log(`Sending ${cases.length} ${options.set} enquiry(ies) to ${target.url}`);

  let failures = 0;
  for (const [i, c] of cases.entries()) {
    if (i > 0) await sleep(SEND_DELAY_MS);
    try {
      const res = await fetch(target.url, {
        method: "POST",
        headers: target.headers,
        body: JSON.stringify(buildPayload(c)),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      await res.body?.cancel();
      console.log(`${c.id} HTTP ${res.status}`);
      if (!res.ok) failures += 1;
    } catch (err) {
      if (isConnectionRefused(err)) {
        const hint = options.direct
          ? "is the dev server running (npm run dev)?"
          : "is n8n running and the workflow published?";
        console.error(`Connection refused at ${target.url}: ${hint}`);
        return 1;
      }
      failures += 1;
      console.log(`${c.id} no HTTP response`);
    }
  }

  if (failures > 0) console.error(`${failures} of ${cases.length} send(s) failed.`);
  return failures > 0 ? 1 : 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : "Unexpected error");
    process.exitCode = 1;
  });
