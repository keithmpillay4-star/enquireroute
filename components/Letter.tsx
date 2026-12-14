/**
 * The drafted reply, set out as the letter it would become: letterhead, who it is to, the
 * subject and the text. It is the one object on
 * the screen with a material (paper tone, a shadow). All text is plain React children.
 */
export function Letter({
  businessName,
  tagline,
  to,
  subject,
  body,
  field,
  muted = false,
}: {
  businessName: string;
  tagline: string;
  to: string;
  subject: string;
  body: string;
  /** Value of the data-field attribute on the text, so tests and scripts can read it. */
  field: "draft" | "final-reply";
  muted?: boolean;
}) {
  return (
    <article
      aria-label="Reply letter"
      className={`max-w-[680px] rounded-[4px] border border-[rgb(28_27_25/0.08)] bg-paper px-5 pb-6 pt-6 shadow-(--shadow-paper) sm:px-14 sm:pb-10 sm:pt-10 ${muted ? "opacity-70" : ""}`}
    >
      <header className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <p className="font-serif text-xl font-medium leading-7">{businessName}</p>
        {tagline ? <p className="text-[13px] text-ink-3">{tagline}</p> : null}
      </header>
      <div className="mb-6 mt-5 border-t border-ink" />
      <p className="break-all text-[13px] leading-5 text-ink-3">To {to}</p>
      <p className="mb-6 break-words text-[13px] leading-5 text-ink-3">Re: {subject || "(no subject)"}</p>
      <div className="whitespace-pre-wrap break-words font-serif text-lg leading-[30px]" data-field={field}>
        {body}
      </div>
    </article>
  );
}
