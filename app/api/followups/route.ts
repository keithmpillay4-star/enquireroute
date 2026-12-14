import { getDb } from "../../../db/client";
import { loadBusinessMd } from "../../../lib/business-facts";
import { handleFollowUps } from "../../../lib/followups";

export async function POST(request: Request): Promise<Response> {
  return handleFollowUps(request, () => ({ db: getDb(), businessMd: loadBusinessMd() }));
}
