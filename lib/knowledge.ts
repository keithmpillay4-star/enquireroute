/**
 * The business file as a knowledge base: small numbered entries that a reply can cite.
 *
 * business.md stays an ordinary document. Each bullet, table row and paragraph becomes one entry, and
 * its id comes from the heading above it ("Opening hours" gives opening-hours-1, opening-hours-2 ...).
 * Ending a line with {#some-id} fixes that entry's id by hand.
 *
 * "Reply templates" are not facts, so they are kept apart. A template headed
 * "### Exact reply: opening_hours" is an exact reply: the app uses the owner's words unchanged.
 */
import { createHash } from "node:crypto";
import Database from "better-sqlite3";

export type Entry = { id: string; section: string; text: string };
export type ExactReply = { id: string; category: string; text: string };
export type Knowledge = {
  entries: Entry[];
  exact: ExactReply[];
  /** Other reply templates, as written, or "". They guide wording only. */
  templates: string;
  /** The file without any templates. */
  facts: string;
};

export const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "entry";

const HEADING = /^(#{1,6})[ \t]+(.+?)[ \t]*#*$/;
const FIXED_ID = /[ \t]*\{#([a-z0-9][a-z0-9-]{0,59})\}[ \t]*$/i;
const EXACT = /^exact reply\s*:\s*([a-z_ -]+?)\s*(?:\(([^)]*)\))?$/i;

export function parseKnowledge(businessMd: string): Knowledge {
  const lines = businessMd.replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/);
  const entries: Entry[] = [];
  const exact: ExactReply[] = [];
  const templates: string[] = [];
  const facts: string[] = [];
  const used = new Set<string>();
  const counts = new Map<string, number>();
  let section = "Business";
  let templateLevel = 0;
  let current: ExactReply | null = null;
  let table: string[] | null = null;
  let block: string[] = [];

  const unique = (id: string) => {
    let out = id;
    for (let n = 2; used.has(out); n++) out = `${id}-${n}`;
    used.add(out);
    return out;
  };
  const push = (raw: string) => {
    const fixed = FIXED_ID.exec(raw);
    const text = (fixed ? raw.slice(0, fixed.index) : raw).replace(/\*\*|__/g, "").replace(/\s+/g, " ").trim();
    if (!text) return;
    const key = slug(section);
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    entries.push({ id: unique(fixed ? fixed[1].toLowerCase() : `${key}-${n}`), section, text });
  };
  const flush = () => {
    if (block.length) push(block.join(" "));
    block = [];
  };

  for (const line of lines) {
    const h = HEADING.exec(line);
    if (h) {
      flush();
      table = null;
      current = null;
      const level = h[1].length;
      if (templateLevel && level <= templateLevel) templateLevel = 0;
      if (!templateLevel && level <= 3 && /^reply templates\b/i.test(h[2])) {
        templateLevel = level;
        continue;
      }
      if (templateLevel) {
        const e = EXACT.exec(h[2]);
        if (e) {
          const category = e[1].trim().toLowerCase().replace(/[ -]+/g, "_");
          current = { id: unique(`exact-${slug(category)}${e[2] ? `-${slug(e[2])}` : ""}`), category, text: "" };
          exact.push(current);
        } else templates.push(line);
        continue;
      }
      section = h[2].replace(/\*\*|__/g, "");
      facts.push(line);
      continue;
    }
    if (templateLevel) {
      if (current) current.text += `${line}\n`;
      else templates.push(line);
      continue;
    }
    facts.push(line);

    if (/^\s*\|/.test(line)) {
      flush();
      const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      if (!table) table = cells;
      else if (!cells.every((c) => /^:?-+:?$/.test(c))) {
        const head: string[] = table;
        push(cells.map((c, i) => (c ? (head[i] ? `${head[i]}: ${c}` : c) : "")).filter(Boolean).join(", "));
      }
      continue;
    }
    table = null;
    if (!line.trim()) flush();
    else if (/^\s*(?:[-*+]|\d+[.)])\s+/.test(line)) {
      flush();
      block.push(line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ""));
    } else {
      block.push(line.trim());
      // A fixed id ends its entry.
      if (FIXED_ID.test(line)) flush();
    }
  }
  flush();
  return {
    entries,
    exact: exact.map((e) => ({ ...e, text: e.text.trim() })).filter((e) => e.text),
    templates: templates.join("\n").trim(),
    facts: facts.join("\n"),
  };
}

/** Up to this many characters of entries, the model reads all of them. Above it, only the ones that match the enquiry. */
export const MAX_KNOWLEDGE_CHARS = 24_000;
const size = (e: Entry) => e.id.length + e.section.length + e.text.length + 6;

const COMMON = new Set("the and for you your our are was were will with that this have has had not but from they them their its can any all out about would could should what when where how much please thank thanks hello regards dear".split(" "));

let index: { key: string; db: Database.Database } | null = null;

function searchIndex(entries: Entry[]): Database.Database {
  const key = createHash("sha256").update(JSON.stringify(entries)).digest("hex");
  if (index?.key === key) return index.db;
  index?.db.close();
  const db = new Database(":memory:");
  db.exec("CREATE VIRTUAL TABLE kb USING fts5(section, text, tokenize = 'porter unicode61')");
  const add = db.prepare("INSERT INTO kb (rowid, section, text) VALUES (?, ?, ?)");
  db.transaction(() => entries.forEach((e, i) => add.run(i + 1, e.section, e.text)))();
  index = { key, db };
  return db;
}

/**
 * The entries to give the model for one enquiry. A small knowledge base is given whole. A large one is
 * searched with SQLite's own full-text index (FTS5), best match first. A hit brings its whole section,
 * so a price does not lose the condition written beside it. The enquiry's words are only ever searched
 * for: each one is quoted, so none of them can act as a search operator.
 */
export function selectEntries(entries: Entry[], enquiry: string, maxChars: number = MAX_KNOWLEDGE_CHARS): Entry[] {
  if (entries.reduce((n, e) => n + size(e), 0) <= maxChars) return entries;
  const words = [...new Set(enquiry.toLowerCase().match(/[\p{L}\p{N}]{3,30}/gu) ?? [])].filter((w) => !COMMON.has(w)).slice(0, 60);
  if (words.length === 0) return [];
  const hits = searchIndex(entries)
    .prepare("SELECT rowid AS n FROM kb WHERE kb MATCH ? ORDER BY bm25(kb, 2.0, 1.0) LIMIT 200")
    .all(words.map((w) => `"${w}"`).join(" OR ")) as { n: number }[];
  const chosen = new Set<Entry>();
  let used = 0;
  const take = (list: Entry[]) => {
    const fresh = list.filter((e) => !chosen.has(e));
    const cost = fresh.reduce((n, e) => n + size(e), 0);
    if (used + cost > maxChars) return false;
    used += cost;
    fresh.forEach((e) => chosen.add(e));
    return true;
  };
  for (const { n } of hits) {
    const hit = entries[n - 1];
    if (!take(entries.filter((e) => e.section === hit.section))) take([hit]);
  }
  return entries.filter((e) => chosen.has(e)); // back in the file's own order
}

/** Entries as the model reads them: "[id] text" under each heading. */
export function renderEntries(entries: Entry[]): string {
  const out: string[] = [];
  let section = "";
  for (const e of entries) {
    if (e.section !== section) out.push(`${out.length ? "\n" : ""}## ${(section = e.section)}`);
    out.push(`[${e.id}] ${e.text}`);
  }
  return out.join("\n");
}

/** What the model is given for one enquiry. The checks use the same call, so only given entries can be cited. */
export function knowledgeFor(businessMd: string, enquiry: { subject: string; body: string }): Knowledge {
  const k = parseKnowledge(businessMd);
  return { ...k, entries: selectEntries(k.entries, `${enquiry.subject}\n${enquiry.body}`) };
}
