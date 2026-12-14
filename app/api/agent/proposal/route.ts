import { getDb } from "../../../../db/client";
import { handleAgentProposal } from "../../../../lib/agent";
import { loadBusinessMd } from "../../../../lib/business-facts";

// POST only. Stores a suggestion for a person to review; it never approves or sends anything.
export async function POST(request: Request): Promise<Response> {
  return handleAgentProposal(request, () => ({ db: getDb(), businessMd: loadBusinessMd() }));
}
