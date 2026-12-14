import { describe, expect, it } from "vitest";
import { categoryLabel, errorLabel, failureReason, STATUS_LABEL, STATUS_TONE, urgencyLabel } from "./labels";

describe("labels", () => {
  it("capitalises category and urgency, dash for none", () => {
    expect(categoryLabel("pricing")).toBe("Pricing");
    expect(urgencyLabel("high")).toBe("High");
    expect(categoryLabel(null)).toBe("-");
    expect(urgencyLabel("odd")).toBe("Odd");
  });
  it("maps error codes to words and falls back to the raw code", () => {
    expect(errorLabel("no_key")).toBe("No API key");
    expect(errorLabel("invalid_output")).toBe("Bad output");
    expect(errorLabel("bad_config")).toBe("Configuration error");
    expect(errorLabel("weird_code")).toBe("weird_code");
    expect(errorLabel(null)).toBe("Unknown error");
  });
  it("failure reason is read from the stored code and shown in words", () => {
    expect(failureReason(["AI step failed (no_key)"])).toBe("No API key");
    expect(failureReason(["AI step failed (timeout)"])).toBe("Timed out");
    expect(failureReason(["AI step failed (made_up)"])).toBe("made_up");
    expect(failureReason(["Complaint: a person should reply"])).toBeNull();
    expect(failureReason([])).toBeNull();
  });
  it("approved and edited share a green tone, rejected stays neutral", () => {
    expect(STATUS_TONE.approved).toBe("tag-ok");
    expect(STATUS_TONE.edited).toBe("tag-ok");
    expect(STATUS_TONE.rejected).toBe("");
  });
  it("status wording", () => {
    expect(STATUS_LABEL.approved).toBe("Approved");
  });
});
