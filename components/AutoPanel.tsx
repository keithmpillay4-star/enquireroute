"use client";

import { useActionState } from "react";
import type { FormState } from "../lib/review-actions";
import { ErrorLine } from "./ReviewForms";

type Action = (prev: FormState, form: FormData) => Promise<FormState>;
const initial: FormState = { error: null };

export function PauseForm({ paused, action }: { paused: boolean; action: Action }) {
  const [state, act, pending] = useActionState(action, initial);
  return (
    <form action={act}>
      <input type="hidden" name="paused" value={paused ? "no" : "yes"} />
      <button type="submit" disabled={pending} className={`btn h-11 ${paused ? "btn-secondary" : "btn-danger"}`}>{paused ? "End the pause" : "Pause all automatic sending"}</button>
      <ErrorLine id="pause-error" state={state} />
    </form>
  );
}

export type CategoryView = {
  key: string;
  label: string;
  on: boolean;
  unlocked: boolean;
  record: { unchanged: number; wording: number; wrong: number; rejected: number; automatic: number; right: number; checked: number };
  /** For example "3.0%", when nothing was wrong. */
  bound: string | null;
  changed: string | null;
  sentToday: number;
  exactReplies: number;
};

export function CategoryCard({ c, minSample, perDay, available, toggle, restart }: {
  c: CategoryView;
  minSample: number;
  perDay: number;
  /** AUTO_SEND is on and its settings are valid. */
  available: boolean;
  toggle: Action;
  restart: Action;
}) {
  const [tState, tAct, tPending] = useActionState(toggle, initial);
  const [rState, rAct, rPending] = useActionState(restart, initial);
  const r = c.record;
  const bad = r.wrong + r.rejected;
  const status = c.on ? (!available ? "Switched on, but automatic sending is off" : c.unlocked ? "On: sent with no person" : "Stopped: a reply was wrong or rejected") : c.unlocked ? (available ? "Off: ready to switch on" : "Off: the record is good enough") : "Locked";
  const cells: [string, number][] = [["Unchanged", r.unchanged], ["Wording only", r.wording], ["Edited because wrong", r.wrong], ["Rejected", r.rejected]];
  return (
    <section aria-label={c.label} data-category={c.key} className="card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-base font-medium">{c.label}</h3>
        <p className={`text-sm ${c.on && available && c.unlocked ? "text-warn" : bad ? "text-danger" : "text-ink-2"}`} data-field="status">{status}</p>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
        {cells.map(([k, v]) => (
          <div key={k}><dt className="text-[13px] text-ink-3">{k}</dt><dd className="font-mono tabular-nums">{v}</dd></div>
        ))}
      </dl>
      <p className="mt-4 text-sm text-ink-2" data-field="evidence">
        {r.checked === 0
          ? "No reply of this kind has been checked yet."
          : bad > 0
            ? `${bad} of ${r.checked} checked replies ${bad === 1 ? "was" : "were"} wrong or rejected.`
            : `None wrong in ${r.checked} checked ${r.checked === 1 ? "reply" : "replies"}. That supports an error rate below about ${c.bound}, with 95% confidence, if future questions are like these.`}
        {bad === 0 && r.right < minSample ? ` Unlocks at ${minSample} with none wrong.` : ""}
      </p>
      <p className="mt-1 text-[13px] text-ink-3">
        {r.automatic > 0 ? `${r.automatic} sent automatically. ` : ""}Automatic attempts in the last 24 hours: {c.sentToday} of {perDay}.
        {c.exactReplies > 0 ? ` Only your ${c.exactReplies === 1 ? "exact reply" : `${c.exactReplies} exact replies`} can be sent.` : ""}
        {c.changed ? ` Last changed ${c.changed}.` : ""}
      </p>
      <div className="mt-4 flex flex-wrap items-start gap-4">
        <form action={tAct}>
          <input type="hidden" name="category" value={c.key} />
          <input type="hidden" name="on" value={c.on ? "no" : "yes"} />
          <button type="submit" disabled={tPending || (!c.on && (!available || !c.unlocked))} className="btn btn-secondary">{c.on ? "Switch off" : "Switch on automatic sending"}</button>
          <ErrorLine id={`${c.key}-toggle-error`} state={tState} />
        </form>
        {r.checked > 0 ? (
          <details className="text-[13px]">
            <summary className="cursor-pointer rounded-sm leading-9 text-ink-3 underline underline-offset-4 hover:text-ink">Start the count again</summary>
            <form action={rAct} className="mt-2 max-w-md">
              <input type="hidden" name="category" value={c.key} />
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="confirm" value="yes" required className="mt-1 size-4 accent-accent" />
                <span>I fixed what caused the wrong replies. Switch this off and count from zero.</span>
              </label>
              <button type="submit" disabled={rPending} className="btn btn-secondary mt-3">Start again</button>
              <ErrorLine id={`${c.key}-restart-error`} state={rState} />
            </form>
          </details>
        ) : null}
      </div>
    </section>
  );
}
