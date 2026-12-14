import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AiCall, Enquiry } from "../db/schema";
import { STATUS_LABEL } from "../lib/labels";
import { AiCallsTable } from "./AiCallsTable";
import { Counts } from "./Counts";
import { EnquiryTable } from "./EnquiryTable";

const enquiry = (over: Partial<Enquiry>): Enquiry =>
  ({ id: 1, sender: "a@example.com", subject: "Hello", body: "Hi there,\nWhat time?", status: "waiting", category: "general", urgency: "low", needsPerson: false, receivedAt: 0, ...over }) as Enquiry;

describe("static markup", () => {
  it("the in-tray is one link per enquiry and shows enquiry text as plain text", () => {
    const html = renderToStaticMarkup(
      createElement(EnquiryTable, {
        rows: [enquiry({ id: 7, subject: "<script>alert(1)</script>", body: "<img src=x onerror=alert(1)>" }), enquiry({ id: 8, needsPerson: true })],
        now: 0,
      }),
    );
    expect(html.match(/<a /g)).toHaveLength(2);
    expect(html).toContain('href="/enquiry/7"');
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("Needs a person");
    expect(html).toContain("What time?");
  });

  it("the empty list still has an h2", () => {
    expect(renderToStaticMarkup(createElement(EnquiryTable, { rows: [], now: 0 }))).toMatch(/<h2[^>]*>Enquiries<\/h2>/);
  });

  it("Counts uses the shared status labels", () => {
    const html = renderToStaticMarkup(createElement(Counts, { counts: { waiting: 1, approved: 2, edited: 3, rejected: 4, failed: 5 } }));
    for (const label of Object.values(STATUS_LABEL)) expect(html).toContain(`>${label}</dt>`);
  });

  it("the scrolling AI call box is a focusable, named region", () => {
    const row: AiCall = { id: 1, enquiryId: 1, time: 1, model: "mock", inputTokens: 0, outputTokens: 0, ms: 1, ok: true, errorCode: null };
    const html = renderToStaticMarkup(
      createElement(AiCallsTable, { summary: { calls: 1, failed: 0, inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 }, rows: [row] }),
    );
    expect(html).toMatch(/<div[^>]*tabindex="0"[^>]*role="region"[^>]*aria-label="[^"]+"/);
  });
});
