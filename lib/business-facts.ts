import { readFileSync } from "node:fs";
import { splitBusinessFile } from "./profile";

/** The business facts: BUSINESS_FILE if set, else ./business.md, without the profile front matter. */
export function loadBusinessMd(): string {
  const text = readFileSync(/*turbopackIgnore: true*/ process.env.BUSINESS_FILE ?? "./business.md", "utf8");
  return splitBusinessFile(text).facts;
}
