import { Suspense } from "react";
import { connection } from "next/server";
import { getDb } from "../db/client";
import { getConfig } from "../config";
import { loadLogData } from "../lib/log-data";
import { loadReviewData } from "../lib/review-data";
import { summariseWaiting } from "../lib/overview";
import { nowMs } from "../lib/inbox";
import { WaitingPanel } from "../components/WaitingPanel";
import { AiCallsTable } from "../components/AiCallsTable";
import { Counts } from "../components/Counts";
import { EnquiryTable } from "../components/EnquiryTable";
import { DeleteAllForm } from "../components/DeleteAllForm";
import { deleteAllAction, rejectSpamAction } from "./actions";
import { CasesStrip } from "../components/CasesStrip";
import { caseStats, listCases } from "../lib/cases";
import { SpamTray } from "../components/SpamTray";
import { pendingSpam } from "../lib/spam";
import { NOTICE_TEXT } from "../lib/notify-approval";
import { requireOwner } from "../lib/session";
import { autoStatus, sendStatus } from "../config";
import { autoSummary } from "../lib/auto-record";
import { SendLog } from "../components/SendLog";
import { latestByEnquiry, listSends } from "../lib/send/records";

// With cacheComponents on, `export const dynamic` is not allowed. Instead the database
// read sits behind connection() inside a Suspense boundary, so it runs per request and
// never at build time. See node_modules/next/dist/docs/app/api-reference/functions/connection.md
async function ReviewList({ searchParams }: { searchParams: Promise<{ notice?: string | string[] }> }) {
  await connection();
  await requireOwner();
  const { notice } = await searchParams;
  const db = getDb();
  const { counts, rows } = loadReviewData(db);
  const log = loadLogData(db, getConfig());
  const overview = summariseWaiting(rows);
  const sending = sendStatus();
  const sends = listSends(db, 50);
  const auto = autoStatus();
  const autoLine = auto.on ? autoSummary(db) : null;
  return (
    <>
      {notice === "n8n-failed" ? (
        <p role="status" className="callout tag-warn mb-6">
          {NOTICE_TEXT}
        </p>
      ) : null}
      {sending.problem ? <p role="status" className="callout tag-warn mb-6">Sending is off: {sending.problem}.</p> : null}
      {auto.problem ? <p role="status" className="callout tag-warn mb-6">Automatic sending is off: {auto.problem}.</p> : null}
      {autoLine ? <p role="status" className="callout tag-warn mb-6">{autoLine}</p> : null}
      <section aria-label="Counts">
        <Counts counts={counts} needsPerson={overview.needsPerson} />
        <CasesStrip stats={caseStats(listCases(db))} sending={sending.on} />
      </section>
      <div className="mt-12 grid gap-8 lg:gap-12 lg:grid-cols-[minmax(0,1fr)_16rem] lg:items-start">
        <section aria-label="Enquiries">
          <SpamTray count={pendingSpam(rows).length} action={rejectSpamAction} />
          <EnquiryTable rows={rows} now={nowMs()} sends={latestByEnquiry(db)} />
        </section>
        <WaitingPanel overview={overview} />
      </div>
      <section aria-label="AI calls" className="mt-12">
        <AiCallsTable summary={log.summary} rows={log.rows} />
      </section>
      {sending.on || sends.length > 0 ? (
        <section aria-label="Send log" className="mt-4">
          <SendLog rows={sends} now={nowMs()} />
        </section>
      ) : null}
      <DeleteAllForm action={deleteAllAction} />
    </>
  );
}

export default function Home(props: PageProps<"/">) {
  return (
    <Suspense fallback={<p role="status" className="text-sm text-ink-2">Loading enquiries</p>}>
      <ReviewList searchParams={props.searchParams} />
    </Suspense>
  );
}
