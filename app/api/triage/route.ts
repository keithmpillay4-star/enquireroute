import { getDb } from "../../../db/client";
import { loadBusinessMd } from "../../../lib/business-facts";
import { sendAutomatically } from "../../../lib/send/auto";
import { handleTriageRequest } from "../../../lib/triage-service";

// The one place automatic sending is connected. It is off by default and checks every gate itself.
// POST only: Next.js answers other methods with 405. POST handlers are never cached.
export async function POST(request: Request): Promise<Response> {
  return handleTriageRequest(request, () => ({ db: getDb(), businessMd: loadBusinessMd(), autoSend: sendAutomatically }));
}
