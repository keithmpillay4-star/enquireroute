import { estimateCostUsd } from "../ai/client";
import type { AiConfig } from "../config";
import type { Db } from "../db/client";
import { aiCallTotals, listAiCalls, type AiCallTotals } from "../db/queries";
import type { AiCall } from "../db/schema";

export const LOG_ROWS = 20;

export type LogSummary = AiCallTotals & { estimatedCostUsd: number };
export type LogData = { summary: LogSummary; rows: AiCall[] };

/** Rows are the newest 20; the summary covers every row. Metadata only: ai_calls holds no enquiry text. */
export function loadLogData(
  db: Db,
  cfg: Pick<AiConfig, "priceInPerMTok" | "priceOutPerMTok">,
  limit: number = LOG_ROWS,
): LogData {
  const totals = aiCallTotals(db);
  return {
    summary: { ...totals, estimatedCostUsd: estimateCostUsd(totals.inputTokens, totals.outputTokens, cfg) },
    rows: listAiCalls(db, limit),
  };
}
