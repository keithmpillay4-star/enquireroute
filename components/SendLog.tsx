import Link from "next/link";
import type { Send } from "../db/schema";
import { formatReceived } from "../lib/review-data";
import { sendError, sendLabel, stateOf } from "../lib/send/records";

const th = "h-10 px-4 font-normal whitespace-nowrap";
const td = "px-4 whitespace-nowrap";

/** Every attempt to send a reply, newest first. No reply text is stored or shown. */
export function SendLog({ rows, now }: { rows: Send[]; now: number }) {
  const bad = rows.filter((r) => ["failed", "unknown"].includes(stateOf(r, now))).length;
  return (
    <details className="card px-4 py-3">
      <summary className="cursor-pointer rounded-sm text-sm text-ink-2 hover:text-ink">
        Send log: last {rows.length} {rows.length === 1 ? "attempt" : "attempts"}, {bad} not sent or not confirmed
      </summary>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-ink-2">Nothing has been sent yet</p>
      ) : (
        <div tabIndex={0} role="region" aria-label="Send log table, scrollable" className="card mt-3 max-h-[307px] overflow-auto">
          <table className="w-full text-left text-sm md:min-w-[40rem]">
            <caption className="sr-only">Last {rows.length} send attempts, newest first</caption>
            <thead className="sticky top-0 border-b border-line bg-raised text-ink-2">
              <tr>
                <th scope="col" className={th}>Time</th>
                <th scope="col" className={th}>Result</th>
                <th scope="col" className={th}>To</th>
                <th scope="col" className={th}>Sent by</th>
                <th scope="col" className={th}>Message id</th>
                <th scope="col" className={th}>Enquiry</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => {
                const wrong = ["failed", "unknown"].includes(stateOf(r, now));
                return (
                  <tr key={r.id} className="h-11">
                    <td className={`${td} tabular-nums`}>{formatReceived(r.time)}</td>
                    <td className={`${td} ${wrong ? "text-danger" : ""}`}>{sendLabel(r, now)}{wrong ? `: ${sendError(r.errorCode)}` : ""}</td>
                    <td className={td}>{r.recipient ?? "deleted"}</td>
                    <td className={td}>{r.sentBy}</td>
                    <td className={`${td} font-mono text-xs`}>{r.messageId ?? "-"}</td>
                    <td className={`${td} tabular-nums`}>{r.enquiryId === null ? "deleted" : <Link href={`/enquiry/${r.enquiryId}`} className="rounded-sm underline underline-offset-4 hover:text-ink">#{r.enquiryId}</Link>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}
