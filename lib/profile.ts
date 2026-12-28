/**
 * Business profile: the few things that identify the business on screen and in the mock
 * sign-off. They live in a small block at the top of business.md ("front matter"), so there
 * is still one file to edit:
 *
 *   ---
 *   name: The Tamboti Room
 *   tagline: Venue hire, Pretoria
 *   sign_off: Kind regards, The Tamboti Room team
 *   ---
 *
 * Plain "key: value" lines only (no YAML library, no nesting). Anything missing falls back to a
 * default built from the name. The front matter is removed before the facts go to the model or
 * the grounding check, so it never counts as a business fact.
 */
import { readFileSync } from "node:fs";
import { parseCapacity } from "./quote";

export type Profile = {
  name: string;
  tagline: string;
  signOff: string;
  /** Words naming the things the business sells. A price in a draft must share one with a business.md line holding that price. */
  itemWords: string[];
  /** Words (e.g. "sunday") near which a price is always flagged, because business.md lists none. */
  unlistedPriceWords: string[];
  /** Extra words this business always wants a person to check, added to the built-in list. */
  extraFlagWords: string[];
  /** Categories the owner lets go to a Gmail draft without in-app approval. Empty (the default) = none. */
  autoDraft: string[];
  /** Settings for quotes worked out from the price list. */
  quote: { latestEnd?: string; earliestStart?: string; holdWords: string[]; depositPercent?: number; capacity: Record<string, number>; note: string; holidays: string[] };
};

/** Used when item_words is not set: generic words, not the sample venue's. */
export const DEFAULT_ITEM_WORDS = ["hour", "deposit", "fee", "booking", "service", "price"];

const DEFAULT_NAME = "Your Business";
const MAX_VALUE = 120;

export function splitBusinessFile(text: string): { front: Record<string, string>; facts: string } {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!m) return { front: {}, facts: text };
  const front: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([a-z_]+)\s*:\s*(.*)$/i.exec(line.trim());
    if (kv) front[kv[1].toLowerCase()] = kv[2].trim().slice(0, MAX_VALUE);
  }
  return { front, facts: text.slice(m[0].length) };
}

/** "a, b ,c" -> ["a","b","c"]: lower case, letters/digits/space/hyphen only, at most 30 items. */
export function wordList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((w) => w.trim().toLowerCase().replace(/[^a-z0-9 -]/g, ""))
    .filter((w) => w.length >= 2 && w.length <= 30)
    .slice(0, 30);
}

export function profileFrom(text: string): Profile {
  const { front } = splitBusinessFile(text);
  const name = front.name || DEFAULT_NAME;
  return {
    name,
    tagline: front.tagline ?? "",
    signOff: front.sign_off || `Kind regards, ${name} team`,
    itemWords: wordList(front.item_words).length ? wordList(front.item_words) : DEFAULT_ITEM_WORDS,
    unlistedPriceWords: wordList(front.unlisted_price_words),
    extraFlagWords: wordList(front.always_flag),
    autoDraft: wordList((process.env.AUTO_DRAFT ?? front.auto_draft)?.replaceAll("_", " ")).map((w) => w.replace(/[ -]+/g, "_")),
    quote: {
      latestEnd: /^\d{2}:\d{2}$/.test(front.quote_latest_end ?? "") ? front.quote_latest_end : undefined,
      holdWords: wordList(front.quote_hold_words),
      earliestStart: /^\d{2}:\d{2}$/.test(front.quote_earliest_start ?? "") ? front.quote_earliest_start : undefined,
      depositPercent: /^\d{1,2}$/.test(front.quote_deposit_percent ?? "") ? Number(front.quote_deposit_percent) : undefined,
      capacity: parseCapacity(front.quote_capacity),
      holidays: (front.quote_holidays ?? "").split(",").map((s) => s.trim()).filter((s) => /^(\d{4}-)?\d{2}-\d{2}$/.test(s)),
      note: (front.quote_note ?? "").replace(/[^A-Za-z0-9 ,.'-]/g, ""),
    },
  };
}

function readBusinessFile(): string {
  return readFileSync(/*turbopackIgnore: true*/ process.env.BUSINESS_FILE ?? "./business.md", "utf8");
}

/** The profile from BUSINESS_FILE (or ./business.md). A missing file gives the defaults. */
export function loadProfile(): Profile {
  try {
    return profileFrom(readBusinessFile());
  } catch {
    return profileFrom("");
  }
}
