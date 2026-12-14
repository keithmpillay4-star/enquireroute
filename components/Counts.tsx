import type { Counts as CountsData } from "../db/queries";
import { STATUS_LABEL } from "../lib/labels";

const KEYS: (keyof CountsData)[] = ["waiting", "approved", "edited", "rejected", "failed"];

// One colour per status, used for the bar and the legend dot. The written label is always shown too.
const FILL: Record<keyof CountsData, string> = {
  waiting: "bg-warn",
  approved: "bg-accent",
  edited: "bg-edited",
  rejected: "bg-rejected",
  failed: "bg-danger",
};

/**
 * The top of the review page: one sentence about what is waiting, one bar showing how all the
 * enquiries divide between the five statuses, and the legend with the exact counts.
 */
export function Counts({ counts, needsPerson }: { counts: CountsData; needsPerson?: number }) {
  const total = KEYS.reduce((n, k) => n + counts[k], 0);
  return (
    <div>
      <h2 className="font-serif text-[32px] font-normal leading-9 sm:text-[40px] sm:leading-[44px]">
        {counts.waiting > 0 ? (
          <>
            <span className="tabular-nums text-warn">{counts.waiting}</span> waiting for a decision
          </>
        ) : (
          "Nothing waiting for a decision"
        )}
      </h2>
      {needsPerson !== undefined && needsPerson > 0 ? (
        <p className="mt-2 text-sm text-ink-2">
          <span className="tabular-nums" data-testid="waiting-needs-person">
            {needsPerson} of {counts.waiting}
          </span>{" "}
          {needsPerson === 1 ? "needs" : "need"} a person
        </p>
      ) : null}

      <div className="mt-6 flex h-2 gap-0.5 overflow-hidden rounded-[2px]" aria-hidden="true">
        {total === 0 ? <div className="grow bg-raised" /> : null}
        {KEYS.filter((k) => counts[k] > 0).map((k) => (
          <div key={k} className={FILL[k]} style={{ flexGrow: counts[k], flexBasis: 0 }} />
        ))}
      </div>

      <dl aria-label="Enquiry counts" className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-[13px]">
        {KEYS.map((key) => (
          <div key={key} className="flex items-center gap-2">
            <span className={`size-2 rounded-full ${FILL[key]}`} aria-hidden="true" />
            <dt className={counts[key] === 0 ? "text-ink-3" : "text-ink-2"}>{STATUS_LABEL[key]}</dt>
            <dd className="tabular-nums" data-count={key}>
              {counts[key]}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
