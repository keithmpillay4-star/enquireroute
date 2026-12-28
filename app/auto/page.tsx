import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import { CategoryCard, PauseForm } from "../../components/AutoPanel";
import { autoStatus, getConfig, sendStatus } from "../../config";
import { getDb } from "../../db/client";
import { AUTO_CATEGORIES, autoBasis } from "../../lib/auto-gates";
import { categorySwitch, isPaused, isUnlocked, trackRecord, upperBound } from "../../lib/auto-record";
import { loadBusinessMd } from "../../lib/business-facts";
import { nowMs } from "../../lib/inbox";
import { parseKnowledge } from "../../lib/knowledge";
import { categoryLabel } from "../../lib/labels";
import { formatReceived } from "../../lib/review-data";
import { autoAttempts } from "../../lib/send/records";
import { requireOwner } from "../../lib/session";
import { categoryAction, pauseAction, restartAction } from "./actions";

async function Auto() {
  await connection();
  await requireOwner();
  const db = getDb();
  const status = autoStatus();
  const paused = isPaused(db);
  let real = false;
  let basis: string | null = null;
  try {
    const ai = getConfig();
    real = ai.mode === "real";
    basis = autoBasis(ai.model);
  } catch {
    // Shown below as a problem: without a model nothing can be counted.
  }
  let exact: { category: string }[] = [];
  try {
    exact = parseKnowledge(loadBusinessMd()).exact;
  } catch {
    // No business file.
  }
  const { minSample, maxPerDay, maxPerCategoryPerDay } = status.config;
  const day = autoAttempts(db, nowMs());
  const heading = "text-base font-medium";
  return (
    <div className="max-w-3xl">
      <p><Link href="/" className="rounded-sm text-sm text-ink-2 underline decoration-ink-3/60 underline-offset-4 hover:text-ink hover:decoration-ink">Back to the list</Link></p>
      <h2 className="mt-6 font-serif text-[32px] font-normal leading-10">Automatic sending</h2>
      <p className="mt-3 text-sm text-ink-2" data-field="overall">
        {paused ? "Paused. Every reply waits for a person." : status.on ? "Available. A category below sends with no person only while it is switched on and unlocked." : "Off. Every reply waits for a person."}
      </p>
      {status.problem ? <p role="status" className="callout tag-warn mt-4">Automatic sending is off: {status.problem}.</p> : null}
      {!status.on && !status.problem ? <p className="mt-2 text-sm text-ink-2">It stays off until AUTO_SEND=on is set where the app runs.{sendStatus().on ? "" : " Sending itself is off too."}</p> : null}
      {!basis ? <p role="status" className="callout tag-warn mt-4">The AI settings could not be read, so nothing can be counted.</p> : !real ? <p className="mt-2 text-sm text-ink-2">Demo mode: demo answers are never counted and never sent automatically.</p> : null}
      <div className="mt-6"><PauseForm key={String(paused)} paused={paused} action={pauseAction} /></div>

      <h3 className={`mt-10 ${heading}`}>What the record shows</h3>
      <p className="mt-1 text-sm text-ink-2">
        The app notes each reply that would have gone out with no person, and what the person who read it then did. A category unlocks after {minSample} of those with none wrong or rejected. At most {maxPerDay} replies in 24 hours are sent this way across all categories: {day.total} so far.
      </p>
      <div className="mt-4 space-y-4">
        {AUTO_CATEGORIES.map((key) => {
          const record = trackRecord(db, key, basis ?? "");
          const sw = categorySwitch(db, key);
          return (
            <CategoryCard
              key={key}
              c={{
                key,
                label: categoryLabel(key),
                on: sw?.on === true,
                unlocked: isUnlocked(record, status.config),
                record,
                bound: record.checked > 0 && record.wrong + record.rejected === 0 ? `${(upperBound(record.checked) * 100).toFixed(1)}%` : null,
                changed: sw ? `${formatReceived(sw.changedAt)} by ${sw.changedBy}` : null,
                sentToday: day.by.get(key) ?? 0,
                exactReplies: exact.filter((e) => e.category === key).length,
              }}
              minSample={minSample}
              perDay={maxPerCategoryPerDay}
              available={status.on}
              toggle={categoryAction}
              restart={restartAction}
            />
          );
        })}
      </div>
      <p className="mt-6 text-sm text-ink-2">Prices, bookings, complaints, spam and general questions can never be sent automatically.{basis && real ? ` Counting for ${basis}: a new model or new rules start the count again.` : ""}</p>
    </div>
  );
}

export default function AutoPage() {
  return (
    <Suspense fallback={<p role="status" className="text-sm text-ink-2">Loading</p>}>
      <Auto />
    </Suspense>
  );
}
