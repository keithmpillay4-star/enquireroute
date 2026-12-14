import { z } from "zod";
import type { Db } from "../db/client";
import { draftFollowUps, followUpDays, noteSent } from "./cases";
import { parsePriceList } from "./quote";
import { checkSecret } from "./triage-service";

const bodySchema = z.object({ sent: z.array(z.unknown()).max(500).default([]), gmail_ok: z.boolean().default(true) });
const sentSchema = z.object({ thread_id: z.string().regex(/^[A-Za-z0-9_.:<>@+=-]{1,200}$/), time: z.number().int().positive() });

/**
 * POST from the n8n schedule, with the thread ids and times of recently sent mail (no text, no
 * addresses). Drafts due follow-ups into the review list; sends nothing.
 */
export async function handleFollowUps(request: Request, getDeps: () => { db: Db; businessMd: string }, env: Record<string, string | undefined> = process.env): Promise<Response> {
  const json = (status: number, body: unknown) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
  if (checkSecret(request.headers.get("x-desk-secret"), env.DESK_SECRET) !== "ok") return json(401, { error: "unauthorized" });
  let input: unknown = {};
  try {
    const raw = (await request.text()).slice(0, 200_000);
    if (raw.trim()) input = JSON.parse(raw);
  } catch {
    return json(400, { error: "invalid JSON" });
  }
  const parsed = bodySchema.safeParse(input);
  if (!parsed.success) return json(400, { error: "invalid input" });
  // A sent message without a usable id or date is skipped, not fatal.
  const sent = parsed.data.sent.flatMap((m) => sentSchema.safeParse(m).data ?? []);
  try {
    const { db, businessMd } = getDeps();
    noteSent(db, sent);
    const drafted = draftFollowUps(db, Date.now(), followUpDays(env), undefined, parsePriceList(businessMd).currency);
    if (!parsed.data.gmail_ok) {
      // An error status makes the n8n run show as failed, so an expired sign-in is noticed.
      console.warn("follow-ups: sent mail was not checked");
      return json(502, { error: "sent mail could not be read: check the Gmail sign-in in n8n", drafted });
    }
    return json(200, { drafted });
  } catch {
    console.error("follow-ups failed: storage error");
    return json(500, { error: "server error" });
  }
}
