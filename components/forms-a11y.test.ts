import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DeleteAllForm } from "./DeleteAllForm";
import { DeleteForm, ReviewForms, SuggestionForm, type SendOffer } from "./ReviewForms";
import { ShadowNote, SourceList } from "./AutoNotes";
import { CategoryCard, PauseForm } from "./AutoPanel";
import { ClearChecks, SendPanel, type Attempt } from "./SendPanel";

const noop = async () => ({ error: null });

type Control = { tag: string; attrs: Record<string, string>; index: number };

function attrsOf(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(/([a-zA-Z-]+)(?:="([^"]*)")?/g)) out[m[1]] = m[2] ?? "";
  return out;
}

/** Every visible form control in the markup, and whether it has an accessible name. */
function unlabelled(html: string): string[] {
  const labelFor = new Set([...html.matchAll(/<label[^>]*\sfor="([^"]+)"/g)].map((m) => m[1]));
  const controls: Control[] = [...html.matchAll(/<(input|textarea|select|button)\b([^>]*)>/g)].map((m) => ({
    tag: m[1],
    attrs: attrsOf(m[2]),
    index: m.index!,
  }));
  const bad: string[] = [];
  for (const c of controls) {
    if (c.tag === "input" && c.attrs.type === "hidden") continue;
    const name = c.attrs["aria-label"] || c.attrs["aria-labelledby"];
    if (name) continue;
    if (c.attrs.id && labelFor.has(c.attrs.id)) continue;
    if (c.tag === "button") {
      // A button is named by its text.
      const after = html.slice(c.index).replace(/^<button[^>]*>/, "");
      if (after.slice(0, after.indexOf("</button>")).replace(/<[^>]+>/g, "").trim()) continue;
    } else {
      // Wrapped in a <label> that is still open at this point.
      const before = html.slice(0, c.index);
      if (before.lastIndexOf("<label") > before.lastIndexOf("</label>")) continue;
    }
    bad.push(`${c.tag} ${JSON.stringify(c.attrs)}`);
  }
  return bad;
}

const review = (canApprove: boolean) =>
  renderToStaticMarkup(
    createElement(ReviewForms, { actions: { approve: noop, edit: noop, reject: noop }, openedAt: 1, draft: "Hi", canApprove }),
  );

describe("form controls have accessible names", () => {
  it("automatic sending: the panel, the note beside a reply, and the edit form's question", () => {
    const record = { unchanged: 99, wording: 0, wrong: 0, rejected: 0, automatic: 0, right: 99, checked: 99 };
    const card = (over: object, available = true) => renderToStaticMarkup(createElement(CategoryCard, { c: { key: "location", label: "Location", on: false, unlocked: false, record, bound: "3.0%", changed: null, sentToday: 0, exactReplies: 0, ...over }, minSample: 100, perDay: 5, available, toggle: noop, restart: noop }));
    const locked = card({});
    expect(locked).toContain("None wrong in 99 checked replies");
    expect(locked).toMatch(/<button[^>]*disabled[^>]*>Switch on/);
    expect(card({ unlocked: true })).not.toMatch(/<button[^>]*disabled[^>]*>Switch on/);
    expect(card({ unlocked: true }, false)).toMatch(/<button[^>]*disabled[^>]*>Switch on/);
    expect(card({ on: true }, false)).toMatch(/<button(?![^>]*disabled)[^>]*>Switch off/);
    const note = renderToStaticMarkup(createElement(ShadowNote, { held: [], waiting: false, outcome: "automatic", markWrong: noop }));
    expect(note).toContain("Sent automatically");
    const edit = renderToStaticMarkup(createElement(ReviewForms, { actions: { approve: noop, edit: noop, reject: noop }, openedAt: 1, draft: "Hi", canApprove: true, shadow: true }));
    expect(edit).toContain('name="wordingOnly"');
    expect(edit).not.toMatch(/name="wordingOnly"[^>]*checked/);
    expect(review(true)).not.toContain("wordingOnly");
    const sources = renderToStaticMarkup(createElement(SourceList, { sources: [{ sentence: "<b>Open</b>", ids: ["a-1", "gone"] }], entries: new Map([["a-1", "Open 09:00"]]) }));
    expect(sources).toContain("&lt;b&gt;Open");
    expect(sources).toContain("no longer in the business file");
    for (const html of [locked, note, edit, renderToStaticMarkup(createElement(PauseForm, { paused: false, action: noop }))]) expect(unlabelled(html)).toEqual([]);
  });

  it("ReviewForms, with and without a draft", () => {
    for (const html of [review(true), review(false)]) {
      expect(html).toContain("<textarea");
      expect(unlabelled(html)).toEqual([]);
    }
  });

  it("DeleteForm", () => {
    const html = renderToStaticMarkup(createElement(DeleteForm, { action: noop }));
    expect(html).toContain('type="checkbox"');
    expect(unlabelled(html)).toEqual([]);
  });

  it("DeleteAllForm", () => {
    const html = renderToStaticMarkup(createElement(DeleteAllForm, { action: noop }));
    expect(html).toContain('type="checkbox"');
    expect(unlabelled(html)).toEqual([]);
  });

  it("the checker itself catches an unlabelled control", () => {
    expect(unlabelled('<textarea id="x" name="y"></textarea>')).toHaveLength(1);
    expect(unlabelled('<label for="x">Name</label><textarea id="x"></textarea>')).toEqual([]);
  });
});

describe("form wiring", () => {
  it("required fields and the no-draft note", () => {
    const html = review(false);
    expect(html).toMatch(/<textarea[^>]*id="reason"[^>]*required|<textarea[^>]*required[^>]*id="reason"/);
    expect(html).toMatch(/<textarea[^>]*id="finalReply"[^>]*required|<textarea[^>]*required[^>]*id="finalReply"/);
    // The disabled Approve button points at the note that explains why.
    expect(html).toMatch(/<button[^>]*disabled[^>]*aria-describedby="no-draft-note"|<button[^>]*aria-describedby="no-draft-note"[^>]*disabled/);
    expect(html).toContain('id="no-draft-note"');
    expect(review(true)).not.toContain("no-draft-note");
  });

  it("the delete-all and delete-one checkboxes are required", () => {
    expect(renderToStaticMarkup(createElement(DeleteForm, { action: noop }))).toMatch(/type="checkbox"[^>]*required|required[^>]*type="checkbox"/);
    expect(renderToStaticMarkup(createElement(DeleteAllForm, { action: noop }))).toMatch(/type="checkbox"[^>]*required|required[^>]*type="checkbox"/);
  });
});

describe("the forms that send", () => {
  const send: SendOffer = { to: "a@example.com", subject: "Re: <b>Hall</b>", test: false, blocked: false, shown: { draft: "k1", edit: "k2", suggestion: "k3" } };
  const forms = (over: Partial<SendOffer> = {}) =>
    renderToStaticMarkup(createElement(ReviewForms, { actions: { approve: noop, edit: noop, reject: noop }, openedAt: 1, draft: "Hi", canApprove: true, send: { ...send, ...over } })) +
    renderToStaticMarkup(createElement(SuggestionForm, { action: noop, openedAt: 1, send: { ...send, ...over } }));
  const attempt: Attempt = { id: 1, label: "Not sent", error: "Google refused the sign-in", time: "t", by: "alex", to: "a@example.com", messageId: null };
  const panel = (state: "sent" | "sending" | "failed" | "unknown", over: Partial<Attempt> = {}, retry: typeof noop | null = noop) =>
    renderToStaticMarkup(createElement(SendPanel, { state, attempts: [{ ...attempt, ...over }], retry, test: false, to: "a@example.com", subject: "Re: Hall" }));

  it("say that approving sends, to whom, and with what subject; every control is named", () => {
    const html = forms();
    expect(unlabelled(html)).toEqual([]);
    expect(html).toContain(">Approve and send<");
    expect(html).toContain("Approve and send the edited reply");
    expect(html).toContain("Approve and send this suggestion");
    expect(html).toContain("a@example.com");
    expect(html).toContain("Re: &lt;b&gt;Hall&lt;/b&gt;");
    expect(html).toMatch(/aria-describedby="send-note"/);
    expect([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]).sort()).toEqual([...new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))].sort());
  });

  it("with sending off, nothing mentions sending", () => {
    expect(review(true)).not.toMatch(/send/i);
    expect(review(true)).toContain("Approve draft as written");
    expect(renderToStaticMarkup(createElement(SuggestionForm, { action: noop, openedAt: 1 }))).toContain(">Approve this suggestion<");
  });

  it("uncleared checks disable all three approve buttons but not Reject; test mode says no email leaves", () => {
    expect(forms({ blocked: true }).match(/<button[^>]*disabled/g)).toHaveLength(3);
    expect(forms().match(/<button[^>]*disabled/g)).toBeNull();
    expect(forms({ test: true })).toContain("no email leaves");
    expect(forms({ test: true })).not.toContain("Approve and send");
  });

  it("a failed or uncertain send is announced and never reads as sent", () => {
    for (const state of ["failed", "unknown"] as const) {
      const html = panel(state);
      expect(html).toContain('role="alert"');
      expect(html).toContain("Retry sending");
      expect(html).not.toContain("Reply sent");
      expect(unlabelled(html)).toEqual([]);
    }
    expect(panel("unknown")).toMatch(/type="checkbox"[^>]*required|required[^>]*type="checkbox"/);
    expect(panel("failed", {}, null)).not.toContain("<button");
    expect(panel("sent", { label: "Sent", error: null })).toContain("Reply sent");
    expect(panel("sent", { label: "Sent", error: null })).not.toContain("<button");
    expect(panel("sent", { label: "Test only, no email sent", error: null })).not.toContain("Reply sent");
  });

  it("the checks form is named and goes away once cleared", () => {
    const html = renderToStaticMarkup(createElement(ClearChecks, { action: noop, flags: ["One"], flagsKey: "k", clearedBy: null }));
    expect(unlabelled(html)).toEqual([]);
    expect(html).toContain("I have checked these");
    expect(renderToStaticMarkup(createElement(ClearChecks, { action: noop, flags: ["One"], flagsKey: "k", clearedBy: "alex" }))).not.toContain("<button");
  });
});
