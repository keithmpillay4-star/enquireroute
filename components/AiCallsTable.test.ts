import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AiCall } from "../db/schema";
import { AiCallsTable } from "./AiCallsTable";

const summary = { calls: 8, failed: 1, inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 };
const row = (id: number, over: Partial<AiCall> = {}): AiCall => ({
  id, enquiryId: id, time: 1_700_000_000_000 + id, model: "mock", inputTokens: 0, outputTokens: 0, ms: 1, ok: true, errorCode: null, ...over,
});
const html = (rows: AiCall[]) => renderToStaticMarkup(createElement(AiCallsTable, { summary, rows }));

describe("AiCallsTable", () => {
  it("shows an accurate scroll caption only when rows overflow", () => {
    expect(html(Array.from({ length: 8 }, (_, i) => row(i + 1)))).toContain("Showing 6 of 8 calls. Scroll for more.");
    expect(html(Array.from({ length: 6 }, (_, i) => row(i + 1)))).not.toContain("Scroll for more");
  });
  it("links the enquiry as #id, says deleted when the link is gone, and words a failure", () => {
    const out = html([row(5), row(6, { enquiryId: null }), row(7, { ok: false, model: "unknown", ms: 0, errorCode: "no_key" })]);
    expect(out).toContain('href="/enquiry/5"');
    expect(out).toContain("#5");
    expect(out).toContain("deleted");
    expect(out).toContain("Failed: No API key");
  });
});
