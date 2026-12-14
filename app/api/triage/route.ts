import { getDb } from "../../../db/client";
import { loadBusinessMd } from "../../../lib/business-facts";
import { handleTriageRequest } from "../../../lib/triage-service";

// POST only: Next.js answers other methods with 405. POST handlers are never cached.
export async function POST(request: Request): Promise<Response> {
  return handleTriageRequest(request, () => ({ db: getDb(), businessMd: loadBusinessMd() }));
}
