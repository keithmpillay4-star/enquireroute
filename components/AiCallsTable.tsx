import Link from "next/link";
import type { AiCall } from "../db/schema";
import type { LogSummary } from "../lib/log-data";
import { formatReceived } from "../lib/review-data";
import { errorLabel } from "../lib/labels";

const nf = new Intl.NumberFormat("en-ZA");
const num = (n: number | null) => (n === null ? "-" : nf.format(n));

const th = "h-10 px-4 font-normal whitespace-nowrap";
const td = "px-4 whitespace-nowrap";

/** Rows visible before the box scrolls. Header 40px + 6 rows of 44px (dividers collapse into the rows) + 3px of card border and header rule. */
const VISIBLE_ROWS = 6;
const BOX_HEIGHT_PX = 40 + VISIBLE_ROWS * 44 + 3;

// Metadata only. ai_calls has no enquiry text, and nothing here reads the enquiries table.
export function AiCallsTable({ summary, rows }: { summary: LogSummary; rows: AiCall[] }) {
  return (
    <details className="card px-4 py-3">
      <summary className="cursor-pointer rounded-sm text-sm text-ink-2 hover:text-ink">
        AI call log: {nf.format(summary.calls)} {summary.calls === 1 ? "call" : "calls"}, {nf.format(summary.failed)} failed
      </summary>
      {summary.calls === 0 ? (
        <p className="mt-3 text-sm text-ink-2">No AI calls yet</p>
      ) : (
        <>
          <p className="mt-3 text-sm text-ink-2" data-testid="ai-summary">
            {nf.format(summary.calls)} calls, {nf.format(summary.failed)} failed, {nf.format(summary.inputTokens)} tokens in,{" "}
            {nf.format(summary.outputTokens)} tokens out. Estimated cost: ${summary.estimatedCostUsd.toFixed(4)} (an estimate)
          </p>
          <div
            tabIndex={0}
            role="region"
            aria-label="AI call log table, scrollable"
            className="card mt-3 overflow-auto"
            style={{ maxHeight: BOX_HEIGHT_PX }}>
            <table className="w-full text-left text-sm md:min-w-[40rem]">
              <caption className="sr-only">Last {rows.length} AI calls, newest first</caption>
              <thead className="sticky top-0 border-b border-line bg-raised text-ink-2">
                <tr>
                  <th scope="col" className={th}>Time</th>
                  <th scope="col" className={th}>Model</th>
                  <th scope="col" className={`${th} hidden text-right md:table-cell`}>Tokens in</th>
                  <th scope="col" className={`${th} hidden text-right md:table-cell`}>Tokens out</th>
                  <th scope="col" className={`${th} hidden text-right md:table-cell`}>Duration (ms)</th>
                  <th scope="col" className={th}>Result</th>
                  <th scope="col" className={th}>Enquiry</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.id} className="h-11">
                    <td className={`${td} tabular-nums`}>{formatReceived(r.time)}</td>
                    <td className={`${td} text-xs`}>{r.model === "unknown" ? "-" : r.model}</td>
                    <td className={`${td} hidden text-right tabular-nums md:table-cell`}>{num(r.inputTokens)}</td>
                    <td className={`${td} hidden text-right tabular-nums md:table-cell`}>{num(r.outputTokens)}</td>
                    <td className={`${td} hidden text-right tabular-nums md:table-cell`}>{!r.ok && !r.ms ? "-" : num(r.ms)}</td>
                    <td className={`${td} ${r.ok ? "" : "text-danger"}`}>{r.ok ? "OK" : `Failed: ${errorLabel(r.errorCode)}`}</td>
                    <td className={`${td} tabular-nums`}>{r.enquiryId === null ? "deleted" : <Link href={`/enquiry/${r.enquiryId}`} className="rounded-sm underline underline-offset-4 hover:text-ink">#{r.enquiryId}</Link>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > VISIBLE_ROWS ? (
            <p className="mt-2 text-xs text-ink-3">{`Showing ${VISIBLE_ROWS} of ${rows.length} calls. Scroll for more.`}</p>
          ) : null}
        </>
      )}
    </details>
  );
}
