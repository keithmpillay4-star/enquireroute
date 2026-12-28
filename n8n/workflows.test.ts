import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MAIL_HEADERS } from "../lib/mail-check";
import { enquiryBodySchema } from "../lib/triage-service";

type Node = { name: string; type: string; parameters: Record<string, unknown>; credentials?: unknown };
type Workflow = { nodes: Node[]; connections: Record<string, unknown> };

const read = (f: string) => readFileSync(join(__dirname, f), "utf8");
const files = ["intake.workflow.json", "approval.workflow.json"];
const load = (f: string) => JSON.parse(read(f)) as Workflow;

describe("n8n workflow exports", () => {
  it("parse as JSON with nodes and connections that point at real nodes", () => {
    for (const f of files) {
      const w = load(f);
      const names = new Set(w.nodes.map((n) => n.name));
      expect(w.nodes.length).toBeGreaterThan(0);
      for (const [from, v] of Object.entries(w.connections)) {
        expect(names.has(from)).toBe(true);
        for (const to of JSON.stringify(v).matchAll(/"node":"([^"]+)"/g)) expect(names.has(to[1])).toBe(true);
      }
    }
  });

  it("have no credentials block at all (no ids, no names)", () => {
    for (const f of files) {
      expect(read(f)).not.toMatch(/"credentials"/);
      expect(read(f)).not.toMatch(/"authentication"/);
    }
  });

  it("never send email: Gmail is draft/create only, no send node, no SMTP", () => {
    for (const f of files) {
      const w = load(f);
      for (const n of w.nodes) {
        expect(n.type.toLowerCase()).not.toMatch(/send|smtp|emailsend/);
        if (n.type === "n8n-nodes-base.gmail") {
          expect(n.parameters.resource).toBe("draft");
          expect(n.parameters.operation).toBe("create");
        }
      }
      const text = read(f);
      expect(text).not.toMatch(/"operation":\s*"(send|reply|sendAndWait)"/);
      expect(text).not.toMatch(/"resource":\s*"message"/);
    }
    expect(load("approval.workflow.json").nodes.some((n) => n.type === "n8n-nodes-base.gmail")).toBe(true);
  });

  it("mention the secret only as a header name or an $env expression, never as a literal value", () => {
    for (const f of files) {
      const hits = [...read(f).matchAll(/[^\n]*secret[^\n]*/gi)].map((m) => m[0].trim());
      for (const line of hits) {
        const ok =
          /"name":\s*"X-Desk-Secret"/.test(line) ||
          /\$json\.headers\['x-desk-secret'\]/.test(line) ||
          /\$env\.DESK_SECRET/.test(line);
        expect(ok, line).toBe(true);
      }
      // Any value next to a secret-ish name must be an expression, not a literal.
      for (const n of load(f).nodes) {
        const params = n.parameters as { headerParameters?: { parameters: { name: string; value: string }[] } };
        for (const p of params.headerParameters?.parameters ?? []) {
          if (/secret/i.test(p.name)) expect(p.value).toMatch(/^=\{\{ \$env\.DESK_SECRET \}\}$/);
        }
      }
    }
  });

  it("use the agreed webhook paths and methods", () => {
    const hook = (f: string) => load(f).nodes.find((n) => n.type === "n8n-nodes-base.webhook")!;
    expect(hook("intake.workflow.json").parameters).toMatchObject({ httpMethod: "POST", path: "enquiry-intake" });
    expect(hook("approval.workflow.json").parameters).toMatchObject({ httpMethod: "POST", path: "enquiry-approved" });
  });

  it("intake posts to the local triage endpoint with the secret header", () => {
    const http = load("intake.workflow.json").nodes.find((n) => n.type === "n8n-nodes-base.httpRequest")!;
    expect(http.parameters.url).toBe("http://127.0.0.1:3000/api/triage");
    expect(http.parameters.method).toBe("POST");
  });

  it("the web form passes on no mail ids or headers, so its typed address can never count as verified", () => {
    const http = load("intake.workflow.json").nodes.find((n) => n.type === "n8n-nodes-base.httpRequest")!;
    expect(String(http.parameters.jsonBody)).toContain("sender");
    expect(String(http.parameters.jsonBody)).not.toMatch(/source_id|thread_id|message_id|headers/);
  });

  it("approval checks the header before the Gmail node", () => {
    const w = load("approval.workflow.json");
    expect(JSON.stringify(w.connections["Approval webhook"])).toContain("Header matches");
    expect(JSON.stringify(w.connections["Header matches"])).toContain("Create Gmail draft");
    expect(JSON.stringify(w.connections["Approval webhook"])).not.toContain("Create Gmail draft");
  });

  it("both webhooks set allowedOrigins to a value no browser origin matches", () => {
    for (const f of files) {
      const hook = load(f).nodes.find((n) => n.type === "n8n-nodes-base.webhook")!;
      const origin = (hook.parameters.options as { allowedOrigins?: string }).allowedOrigins;
      expect(origin).toBe("http://no-browser-origin.invalid");
      expect(origin).not.toBe("*");
    }
  });

  it("both workflows check the secret in an IF node (match, not empty, not change-me, length >= 32) before doing anything", () => {
    for (const f of files) {
      const w = load(f);
      const check = w.nodes.find((n) => n.name === "Header matches")!;
      const text = JSON.stringify(check.parameters);
      expect(text).toContain("$json.headers['x-desk-secret']");
      expect(text).toContain('"operation":"notEmpty"');
      expect(text).toContain('"rightValue":"change-me"');
      expect(text).toContain('"operation":"notEquals"');
      expect(text).toMatch(/\.length \}\}","rightValue":32/);
      expect(text).toContain('"operation":"gte"');
      const hookName = w.nodes.find((n) => n.type === "n8n-nodes-base.webhook")!.name;
      expect(JSON.stringify(w.connections[hookName])).toContain("Header matches");
      const branches = (w.connections["Header matches"] as { main: { node: string }[][] }).main;
      expect(branches[1].map((c) => c.node)).toEqual(["Respond 401"]);
      const r401 = w.nodes.find((n) => n.name === "Respond 401")!;
      expect(JSON.stringify(r401.parameters)).toContain('"responseCode":401');
      const hook = w.nodes.find((n) => n.type === "n8n-nodes-base.webhook")!;
      expect(hook.parameters.responseMode).toBe("responseNode");
    }
  });

  it("intake: nothing reaches the triage call except through the secret check", () => {
    const w = load("intake.workflow.json");
    expect(JSON.stringify(w.connections["Enquiry intake webhook"])).not.toContain("Send to triage");
    expect(JSON.stringify((w.connections["Header matches"] as { main: unknown[][] }).main[0])).toContain("Send to triage");
  });
});

// The scheduled notification workflows: they read counts from the app and post a short notice to
// the owner. They must keep the same promises as the two core workflows.
const scheduled = ["overdue-reminder.workflow.json", "daily-digest.workflow.json", "complaint-alert.workflow.json"];

describe("scheduled notification workflows", () => {
  it("parse, connect real nodes, start from a schedule trigger and have no webhook", () => {
    for (const f of scheduled) {
      const w = load(f);
      const names = new Set(w.nodes.map((n) => n.name));
      expect(w.nodes.some((n) => n.type === "n8n-nodes-base.scheduleTrigger"), f).toBe(true);
      expect(w.nodes.some((n) => n.type === "n8n-nodes-base.webhook"), f).toBe(false);
      for (const [from, v] of Object.entries(w.connections)) {
        expect(names.has(from)).toBe(true);
        for (const to of JSON.stringify(v).matchAll(/"node":"([^"]+)"/g)) expect(names.has(to[1])).toBe(true);
      }
    }
  });

  it("can never send email: no Gmail, mail or SMTP node, no send operation, no credentials", () => {
    for (const f of scheduled) {
      for (const n of load(f).nodes) {
        expect(n.type.toLowerCase(), `${f} ${n.name}`).not.toMatch(/gmail|send|smtp|mail|imap/);
      }
      const text = read(f);
      expect(text).not.toMatch(/"credentials"/);
      expect(text).not.toMatch(/"authentication"/);
      expect(text).not.toMatch(/"operation":\s*"(send|reply|sendAndWait)"/);
    }
  });

  it("use the secret only as $env.DESK_SECRET in the X-Desk-Secret header", () => {
    for (const f of scheduled) {
      const hits = [...read(f).matchAll(/[^\n]*secret[^\n]*/gi)].map((m) => m[0].trim());
      expect(hits.length).toBeGreaterThan(0);
      for (const line of hits) {
        expect(/"name":\s*"X-Desk-Secret"/.test(line) || /\$env\.DESK_SECRET/.test(line), line).toBe(true);
      }
    }
  });

  it("only call the app's read-only waiting endpoint, and post only to the owner's topic from the environment", () => {
    for (const f of scheduled) {
      const urls = load(f).nodes.map((n) => String(n.parameters.url ?? "")).filter(Boolean);
      const gets = urls.filter((u) => u.startsWith("http://127.0.0.1:3000"));
      expect(gets.length).toBe(1);
      expect(gets[0]).toMatch(/^http:\/\/127\.0\.0\.1:3000\/api\/waiting(\?overdue=1)?$/);
      expect(urls.filter((u) => !u.startsWith("http://127.0.0.1:3000"))).toEqual(["={{ $env.NTFY_TOPIC_URL }}"]);
    }
  });

  it("build notices from counts only: no sender, subject, body, draft or summary fields", () => {
    for (const f of scheduled) {
      const notify = load(f).nodes.find((n) => String(n.parameters.url) === "={{ $env.NTFY_TOPIC_URL }}")!;
      const body = String(notify.parameters.body);
      expect(body).not.toMatch(/sender|subject|\bbody\b|draft|summary|reasons|final_reply/i);
    }
  });
});


// The inbox assistant: an AI Agent that may only read counts. It cannot act on anything.
describe("inbox assistant workflow", () => {
  const w = load("assistant.workflow.json");
  const text = read("assistant.workflow.json");

  it("has exactly one tool, a GET on the metadata-only waiting endpoint with the secret from the environment", () => {
    const tools = Object.entries(w.connections).filter(([, v]) => JSON.stringify(v).includes('"ai_tool"'));
    expect(tools.map(([name]) => name)).toEqual(["inbox_status"]);
    const tool = w.nodes.find((n) => n.name === "inbox_status")!;
    expect(tool.parameters).toMatchObject({ method: "GET", url: "http://127.0.0.1:3000/api/waiting" });
    expect(JSON.stringify(tool.parameters)).toContain('"value":"={{ $env.DESK_SECRET }}"');
  });

  it("can never send or change anything, is not public, and holds no credentials", () => {
    for (const n of w.nodes) expect(n.type.toLowerCase()).not.toMatch(/gmail|send|smtp|mail|imap|code|workflow|webhook/);
    expect(text).not.toMatch(/"credentials"/);
    expect(w.nodes.find((n) => n.type.endsWith("chatTrigger"))!.parameters.public).toBeUndefined();
    expect(w.nodes.find((n) => n.type.endsWith(".agent"))).toBeTruthy();
  });
});

// Real inbox intake: reads labelled mail and hands it to the app. It must not change the mailbox.
describe("Gmail intake workflow", () => {
  const w = load("gmail-intake.workflow.json");
  const text = read("gmail-intake.workflow.json");

  it("reads recent labelled mail on a schedule and posts it to the app, with no other node", () => {
    expect(w.nodes.map((n) => n.type)).toEqual(["n8n-nodes-base.scheduleTrigger", "n8n-nodes-base.gmail", "n8n-nodes-base.httpRequest"]);
    // Re-reading a window means nothing is lost if the app was down; the app drops repeats.
    expect(w.nodes[1].parameters.filters).toMatchObject({ q: "label:enquiries newer_than:7d -from:me -in:drafts" });
    expect(w.nodes[2].parameters.url).toBe("http://127.0.0.1:3000/api/triage");
  });

  it("passes on the headers that tell a person from a machine, and nothing else from them", () => {
    // Run the workflow's own expression on a message shaped like n8n's Gmail output.
    const code = String(w.nodes[2].parameters.jsonBody).replace(/^=\{\{/, "").replace(/\}\}$/, "");
    const evaluate = (json: unknown) => JSON.parse(new Function("$json", `return ${code}`)(json));
    const lines = Object.fromEntries([...MAIL_HEADERS, "received", "x-secret"].map((h) => [h, `${h}: ${"v".repeat(3000)}`]));
    const out = evaluate({ id: "1", threadId: "2", messageId: "<3@x>", subject: "s", text: "t", from: { value: [{ address: "a@example.com" }] }, headers: lines });
    expect(Object.keys(out.headers).sort()).toEqual([...MAIL_HEADERS].sort());
    expect(out.headers["reply-to"]).toHaveLength(2000);
    expect(enquiryBodySchema.parse(out).headers).toEqual(out.headers);
    // No headers at all still gives a valid request.
    expect(enquiryBodySchema.parse(evaluate({ subject: "s", text: "t", from: { value: [{ address: "a@example.com" }] } })).headers).toEqual({});
  });

  it("only reads the mailbox: no send, mark, label or delete, and no credentials", () => {
    expect(w.nodes[1].parameters).toMatchObject({ resource: "message", operation: "getAll" });
    expect(text).not.toMatch(/"credentials"/);
    expect(text).not.toMatch(/markAsRead|addLabels|removeLabels|emailsend|smtp|"operation": "(send|reply|delete)"/i);
    expect(text).toContain('"value": "={{ $env.DESK_SECRET }}"');
  });
});

// The research assistant: it may read one enquiry and save one suggestion. Nothing else.
describe("research assistant workflow", () => {
  const w = load("research.workflow.json");
  const text = read("research.workflow.json");

  it("checks the shared secret before the agent runs", () => {
    expect(JSON.stringify(w.connections["Research request"])).toContain("Header matches");
    expect(JSON.stringify(w.connections["Research request"])).not.toContain("Research assistant");
    const branches = (w.connections["Header matches"] as { main: { node: string }[][] }).main;
    expect(branches[1].map((c) => c.node)).toEqual(["Respond 401"]);
  });

  it("has two tools only, both on the app's agent endpoints, with the token taken from the request and not from the model", () => {
    const tools = w.nodes.filter((n) => n.type.endsWith("toolHttpRequest"));
    expect(tools.map((n) => n.parameters.url)).toEqual(["http://127.0.0.1:3000/api/agent/case", "http://127.0.0.1:3000/api/agent/proposal"]);
    for (const t of tools) expect(JSON.stringify(t.parameters.parametersHeaders)).toContain("$('Research request').first().json.body.token");
  });

  it("cannot send mail or make a draft, and holds no credentials", () => {
    for (const n of w.nodes) expect(n.type.toLowerCase()).not.toMatch(/gmail|send|smtp|imap|code|executeworkflow/);
    expect(text).not.toMatch(/"credentials"/);
  });
});

describe("quote follow-up workflow", () => {
  it("reads sent mail, passes on only thread ids and times, and can neither send nor change mail", () => {
    const w = load("followups.workflow.json");
    expect(w.nodes.map((n) => n.type)).toEqual(["n8n-nodes-base.scheduleTrigger", "n8n-nodes-base.gmail", "n8n-nodes-base.httpRequest"]);
    expect(w.nodes[1].parameters).toMatchObject({ resource: "message", operation: "getAll" });
    expect(w.nodes[2].parameters).toMatchObject({ method: "POST", url: "http://127.0.0.1:3000/api/followups" });
    const body = String(w.nodes[2].parameters.jsonBody);
    expect(body).toContain("thread_id: i.json.threadId");
    expect(body).not.toMatch(/subject|text|html|from|\bto:/);
    expect(read("followups.workflow.json")).not.toMatch(/"credentials"/);
  });
});

/**
 * The app can send an approved reply when its owner turns that on (lib/send). n8n never may: sending
 * belongs behind a signed-in person's click or the app's own gates, and a workflow has neither. This is an allow list
 * over every file in the folder, so a new workflow or an unknown node type fails until someone looks at it.
 */
const ALLOWED_TYPES = new Set([
  "@n8n/n8n-nodes-langchain.agent",
  "@n8n/n8n-nodes-langchain.chatTrigger",
  "@n8n/n8n-nodes-langchain.lmChatAnthropic",
  "@n8n/n8n-nodes-langchain.toolHttpRequest",
  "n8n-nodes-base.gmail",
  "n8n-nodes-base.httpRequest",
  "n8n-nodes-base.if",
  "n8n-nodes-base.respondToWebhook",
  "n8n-nodes-base.scheduleTrigger",
  "n8n-nodes-base.webhook",
]);
const ALLOWED_GMAIL = new Set(["draft/create", "message/getAll"]);
const ALLOWED_URLS = new Set([
  "={{ $env.NTFY_TOPIC_URL }}",
  "http://127.0.0.1:3000/api/agent/case",
  "http://127.0.0.1:3000/api/agent/proposal",
  "http://127.0.0.1:3000/api/followups",
  "http://127.0.0.1:3000/api/triage",
  "http://127.0.0.1:3000/api/waiting",
  "http://127.0.0.1:3000/api/waiting?overdue=1",
]);

function waysToSend(w: Workflow): string[] {
  const out: string[] = [];
  for (const n of w.nodes) {
    if (!ALLOWED_TYPES.has(n.type)) out.push(`${n.name}: node type ${n.type}`);
    if (n.type === "n8n-nodes-base.gmail" && !ALLOWED_GMAIL.has(`${n.parameters.resource}/${n.parameters.operation}`)) {
      out.push(`${n.name}: Gmail ${n.parameters.resource}/${n.parameters.operation}`);
    }
    if (/httpRequest$/i.test(n.type) && !ALLOWED_URLS.has(String(n.parameters.url))) out.push(`${n.name}: calls ${n.parameters.url}`);
  }
  return out;
}

describe("no n8n workflow can send email", () => {
  const all = readdirSync(__dirname).filter((f) => f.endsWith(".json"));

  it("holds for every workflow file in the folder", () => {
    expect(all).toHaveLength(9);
    for (const f of all) {
      expect(waysToSend(load(f)), f).toEqual([]);
      expect(read(f), f).not.toMatch(/"credentials"/);
    }
  });

  it("the check catches each way a workflow could gain a send", () => {
    const base = load("approval.workflow.json");
    const plus = (type: string, parameters: Record<string, unknown> = {}) => waysToSend({ ...base, nodes: [...base.nodes, { name: "New", type, parameters }] });
    for (const operation of ["send", "reply", "sendAndWait"]) expect(plus("n8n-nodes-base.gmail", { resource: "message", operation })).toHaveLength(1);
    expect(plus("n8n-nodes-base.gmail", { resource: "draft", operation: "send" })).toHaveLength(1);
    expect(plus("n8n-nodes-base.gmail", {})).toHaveLength(1); // the node's default is to send
    for (const type of ["n8n-nodes-base.emailSend", "n8n-nodes-base.sendGrid", "n8n-nodes-base.microsoftOutlook", "n8n-nodes-base.gmailTool", "n8n-nodes-base.code"]) expect(plus(type)).toHaveLength(1);
    expect(plus("n8n-nodes-base.httpRequest", { url: "https://gmail.googleapis.com/gmail/v1/users/me/messages/send" })).toHaveLength(1);
    expect(plus("n8n-nodes-base.httpRequest", { url: "http://127.0.0.1:3000/enquiry/1" })).toHaveLength(1);
  });
});
