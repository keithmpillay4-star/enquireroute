import Link from "next/link";
import { formatReceived } from "../lib/review-data";
import { shortTime, snippetOf } from "../lib/inbox";
import { categoryLabel, STATUS_LABEL } from "../lib/labels";
import type { Enquiry, Send } from "../db/schema";
import { sendLabel, stateOf } from "../lib/send/records";
import { AUTO_DECIDER } from "../lib/auto-draft";

const DOT: Record<Enquiry["status"], string> = {
  waiting: "bg-warn",
  approved: "bg-accent",
  edited: "bg-edited",
  rejected: "bg-rejected",
  failed: "bg-danger",
};
const WORD: Record<Enquiry["status"], string> = {
  waiting: "text-warn",
  approved: "text-ok",
  edited: "text-ok",
  rejected: "text-ink-2",
  failed: "text-danger",
};

// The in-tray. All enquiry text below is rendered as plain React text children, which React escapes.
// A row is one link. Waiting rows are set heavier than decided ones, like unread mail.
export function EnquiryTable({ rows, now, sends }: { rows: Enquiry[]; now: number; sends?: Map<number, Send> }) {
  if (rows.length === 0) {
    return (
      <div>
        <h2 className="text-base font-medium">Enquiries</h2>
        <div className="card mt-3 border-dashed px-4 py-12 text-center">
          <p className="font-medium">No enquiries yet</p>
          <p className="mt-1 text-sm text-ink-2">
            Run <code className="font-mono text-ink">npm run seed</code> or send one to{" "}
            <code className="font-mono text-ink">/api/triage</code>
          </p>
        </div>
      </div>
    );
  }
  return (
    <div>
      <div className="flex items-baseline gap-3">
        <h2 className="text-base font-medium">Enquiries</h2>
        <span className="text-[13px] text-ink-3">newest first</span>
      </div>
      <ol className="mt-3 divide-y divide-line border-y border-line" aria-label="Enquiries, newest first">
        {rows.map((r) => {
          const open = r.status === "waiting";
          const sent = sends?.get(r.id);
          return (
            <li key={r.id}>
              <Link
                href={`/enquiry/${r.id}`}
                className="grid grid-cols-[8px_minmax(0,1fr)_auto] gap-x-4 px-4 py-3 transition-colors duration-150 hover:bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent md:min-h-16 md:grid-cols-[8px_200px_minmax(0,1fr)_96px_88px] md:px-4"
              >
                <span className={`col-start-1 row-start-1 mt-[7px] size-2 rounded-full ${DOT[r.status]}`} aria-hidden="true" />
                <span className={`col-start-2 row-start-1 truncate text-sm leading-5 ${open ? "font-medium text-ink" : "text-ink-2"}`}>{r.sender}</span>
                <span className={`col-start-2 row-start-2 truncate text-sm leading-5 md:col-start-3 md:row-start-1 ${open ? "font-medium text-ink" : "text-ink-2"}`}>
                  {r.subject || "(no subject)"}
                </span>
                <span className="col-start-2 row-start-3 truncate text-[13px] leading-5 text-ink-3 md:col-start-3 md:row-start-2">{snippetOf(r.body)}</span>
                {sent ? (
                  <span className={`col-start-2 row-start-4 text-xs leading-5 md:row-start-2 ${{ sent: "text-ok", sending: "text-ink-2", failed: "text-danger", unknown: "text-danger" }[stateOf(sent, now)]}`}>{sendLabel(sent, now)}</span>
                ) : r.needsPerson && !r.followUp ? (
                  <span className="col-start-2 row-start-4 text-xs leading-5 text-warn md:row-start-2">Needs a person</span>
                ) : r.draftHandoff === "failed" ? (
                  <span className="col-start-2 row-start-4 text-xs leading-5 text-danger md:row-start-2">Gmail draft failed</span>
                ) : r.followUp ? (
                  <span className="col-start-2 row-start-4 text-xs leading-5 text-warn md:row-start-2">Follow-up</span>
                ) : r.decidedBy === AUTO_DECIDER ? (
                  <span className="col-start-2 row-start-4 text-xs leading-5 text-ok md:row-start-2">Drafted by your rules</span>
                ) : null}
                <span className="hidden text-[13px] leading-5 text-ink-2 md:col-start-4 md:row-start-1 md:block">{categoryLabel(r.category)}</span>
                <time
                  dateTime={new Date(r.receivedAt).toISOString()}
                  title={formatReceived(r.receivedAt)}
                  className="col-start-3 row-start-1 text-right font-mono text-xs leading-5 tabular-nums text-ink-3 md:col-start-5"
                >
                  {shortTime(r.receivedAt, now)}
                </time>
                <span className={`col-start-3 row-start-2 text-right text-xs leading-5 md:col-start-5 ${WORD[r.status]}`}>{STATUS_LABEL[r.status]}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
