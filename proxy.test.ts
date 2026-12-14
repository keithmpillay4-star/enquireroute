import { describe, expect, it } from "vitest";
import { isAllowedHost } from "./proxy";

describe("isAllowedHost", () => {
  it("allows the loopback names, with any port", () => {
    for (const h of ["127.0.0.1:3000", "localhost:3000", "[::1]:3000", "127.0.0.1", "LOCALHOST:8080", "[::1]"]) {
      expect(isAllowedHost(h), h).toBe(true);
    }
  });

  it("refuses everything else", () => {
    for (const h of [
      "evil.example",
      "evil.example:3000",
      "localhost.evil.example:3000",
      "127.0.0.1.evil.example",
      "0.0.0.0:3000",
      "127.0.0.2:3000",
      "192.168.1.5:3000",
      "localhost:abc",
      "localhost:3000@evil.example",
      "evil.example/localhost",
      "",
      null,
      undefined,
    ]) {
      expect(isAllowedHost(h), String(h)).toBe(false);
    }
  });
});

import { MIN_PASSCODE_LENGTH, passcodeMatches } from "./proxy";

const basic = (user: string, pass: string) => "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");

describe("passcodeMatches (hosted preview)", () => {
  const pass = "correct-horse-battery";

  it("accepts the right passcode with any user name", () => {
    expect(passcodeMatches(basic("demo", pass), pass)).toBe(true);
    expect(passcodeMatches(basic("", pass), pass)).toBe(true);
  });

  it("keeps a colon inside the passcode", () => {
    expect(passcodeMatches(basic("u", "abc:def:ghi-jkl"), "abc:def:ghi-jkl")).toBe(true);
  });

  it("refuses wrong, missing or malformed credentials", () => {
    for (const h of [basic("u", "wrong-passcode-here"), basic("u", pass + "x"), "Bearer " + pass, "Basic !!!", "Basic " + Buffer.from("nocolon").toString("base64"), "", null, undefined]) {
      expect(passcodeMatches(h, pass), String(h)).toBe(false);
    }
  });

  it("refuses everything when the passcode is too short", () => {
    const short = "x".repeat(MIN_PASSCODE_LENGTH - 1);
    expect(passcodeMatches(basic("u", short), short)).toBe(false);
  });
});
