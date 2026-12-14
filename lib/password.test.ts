import { describe, expect, it } from "vitest";
import { hashPassword, MIN_PASSWORD_LENGTH, verifyPassword } from "./password";

describe("password hashing", () => {
  it("verifies the right password and rejects a wrong one", async () => {
    const h = await hashPassword("correct horse battery");
    expect(h.startsWith("scrypt:32768:8:1:")).toBe(true);
    expect(await verifyPassword("correct horse battery", h)).toBe(true);
    expect(await verifyPassword("correct horse batterz", h)).toBe(false);
    expect(await verifyPassword("", h)).toBe(false);
  });
  it("uses a new salt each time", async () => {
    const [a, b] = await Promise.all([hashPassword("same password here"), hashPassword("same password here")]);
    expect(a).not.toBe(b);
  });
  it("refuses a short password", async () => {
    await expect(hashPassword("x".repeat(MIN_PASSWORD_LENGTH - 1))).rejects.toThrow(/at least 12/);
  });
  it("treats malformed or tampered hashes as a mismatch, without throwing", async () => {
    const bad = [
      "",
      "plain",
      "scrypt:1:2:3",
      "bcrypt:a:b:c:d:e",
      "scrypt:abc:8:1:c2FsdA==:aGFzaA==",
      "scrypt:1048576:8:1:c2FsdHNhbHRzYWx0:aGFzaA==",
    ];
    for (const b of bad) {
      expect(await verifyPassword("anything at all", b)).toBe(false);
    }
  });
  it("has no dollar sign, so an .env loader cannot expand it", async () => {
    expect(await hashPassword("a perfectly fine password")).not.toContain("$");
  });
  it("normalises Unicode so the same password typed two ways matches", async () => {
    const h = await hashPassword("café au lait 2026");
    expect(await verifyPassword("café au lait 2026", h)).toBe(true);
  });
});
