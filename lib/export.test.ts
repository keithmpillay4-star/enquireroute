import { describe, expect, it } from "vitest";
import type { Enquiry } from "../db/schema";
import { columns, csvCell, toCsv, toJson } from "./export";

const row = (over: Partial<Enquiry> = {}): Enquiry => ({
  id: 1,
  receivedAt: Date.UTC(2026, 11, 12, 8, 30),
  sender: "a@example.com",
  subject: "Hours",
  body: "When do you open?",
  status: "approved",
  draftHandoff: null,
  sourceId: null,
  threadId: null,
  messageIdHeader: null,
  flagsClearedAt: null,
  flagsClearedBy: null,
  flagsClearedFor: null,
  sources: null,
  autoHeld: null,
  autoBasis: null,
  proposal: null,
  proposalKind: null,
  proposalNote: null,
  proposalReasons: null,
  agentTokenHash: null,
  usedProposal: null,
  caseId: null,
  followUp: null,
  category: "general",
  urgency: "normal",
  summary: "Asks hours",
  draft: "We open at 9.",
  finalReply: "We open at 9.",
  needsPerson: false,
  reasons: [],
  rejectReason: null,
  decidedAt: Date.UTC(2026, 11, 12, 9, 0),
  reviewSeconds: 30,
  decidedBy: "alex",
  ...over,
});

describe("export", () => {
  it("exports metadata only by default: no sender, subject, body, draft or reply", () => {
    const csv = toCsv([row()], false);
    expect(csv.split("\r\n")[0]).toBe("id,received_at,status,category,urgency,needs_person,decided_at,decided_by,review_seconds");
    for (const leak of ["a@example.com", "Hours", "When do you open", "We open at 9"]) expect(csv).not.toContain(leak);
    expect(toJson([row()], false)).not.toContain("example.com");
  });
  it("includes text only when asked", () => {
    expect(columns(true)).toContain("body");
    expect(toCsv([row()], true)).toContain("When do you open?");
    expect(JSON.parse(toJson([row()], true))[0]).toMatchObject({ sender: "a@example.com", final_reply: "We open at 9." });
  });
  it("writes ISO dates and empty cells for missing values", () => {
    const csv = toCsv([row({ category: null, decidedAt: null, decidedBy: null, reviewSeconds: null })], false);
    expect(csv.split("\r\n")[1]).toBe("1,2026-12-12T08:30:00.000Z,approved,,normal,false,,,");
  });
  it("quotes commas, quotes and newlines", () => {
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
  });
  it("neutralises spreadsheet formulas in customer text", () => {
    for (const evil of ["=HYPERLINK(\"http://x\")", "+cmd", "-1+1", "@SUM(A1)", "\tTAB"]) {
      expect(csvCell(evil).replace(/^"/, "").startsWith("'"), evil).toBe(true);
    }
    expect(csvCell("normal text")).toBe("normal text");
  });
});
