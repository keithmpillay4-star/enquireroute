import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DeleteAllForm } from "./DeleteAllForm";
import { DeleteForm, ReviewForms } from "./ReviewForms";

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
