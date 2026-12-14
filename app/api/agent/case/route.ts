import { connection } from "next/server";
import { getDb } from "../../../../db/client";
import { handleAgentCase } from "../../../../lib/agent";
import { loadBusinessMd } from "../../../../lib/business-facts";

// GET only. Needs the shared secret and the one-time token of one enquiry.
export async function GET(request: Request): Promise<Response> {
  await connection();
  return handleAgentCase(request, () => ({ db: getDb(), businessMd: loadBusinessMd() }));
}
