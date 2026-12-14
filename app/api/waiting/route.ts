import { connection } from "next/server";
import { getDb } from "../../../db/client";
import { handleWaitingRequest } from "../../../lib/waiting";

// GET only, read-only, metadata only. Needs the X-Desk-Secret header (same as /api/triage).
export async function GET(request: Request): Promise<Response> {
  await connection();
  return handleWaitingRequest(request, getDb);
}
