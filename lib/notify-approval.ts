import { usableSecret } from "./desk-secret";

/**
 * Tells n8n that a reply was approved, so n8n can create a Gmail DRAFT (decision D4).
 *
 * Rules:
 * - Opt-in: with N8N_APPROVAL_URL unset nothing happens (mock demos work without n8n).
 * - Never throws. The approval is already saved; a failed notice must not undo it.
 * - The body holds only {to, subject, reply} and, for inbox mail, the thread id. Logs hold only codes and ids, never text.
 * - The shared secret goes in the X-Desk-Secret header (decision D3). An unset or
 *   placeholder secret is refused, because n8n would only answer 401.
 */

export const DEFAULT_APPROVAL_URL = "http://127.0.0.1:5678/webhook/enquiry-approved";
export const NOTIFY_TIMEOUT_MS = 5_000;

export type NotifyPayload = { to: string; subject: string; reply: string; thread_id?: string };

export type NotifyErrorCode =
  | "no_secret"
  | "bad_recipient"
  | "bad_url"
  | "http_error"
  | "timeout"
  | "network_error";

/** ok with skipped=true means "n8n is not configured, nothing was sent". */
export type NotifyResult =
  | { ok: true; skipped?: boolean }
  | { ok: false; error_code: NotifyErrorCode; http_status?: number };

export type NotifyOptions = {
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

export async function notifyApproval(payload: NotifyPayload, opts: NotifyOptions = {}): Promise<NotifyResult> {
  try {
    const env = opts.env ?? process.env;
    const configured = env.N8N_APPROVAL_URL?.trim();
    if (!configured) return { ok: true, skipped: true };

    const secret = usableSecret(env.DESK_SECRET);
    if (!secret) return { ok: false, error_code: "no_secret" };

    let url: URL;
    try {
      url = new URL(configured);
    } catch {
      return { ok: false, error_code: "bad_url" };
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return { ok: false, error_code: "bad_url" };

    const doFetch = opts.fetch ?? fetch;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? NOTIFY_TIMEOUT_MS);
    try {
      const res = await doFetch(url.toString(), {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Desk-Secret": secret },
        // thread_id is left out entirely when there is none (JSON.stringify drops undefined).
        body: JSON.stringify({ to: payload.to, subject: payload.subject, reply: payload.reply, thread_id: payload.thread_id }),
        signal: controller.signal,
        redirect: "error",
      });
      if (!res.ok) return { ok: false, error_code: "http_error", http_status: res.status };
      return { ok: true };
    } catch (e) {
      const aborted = controller.signal.aborted || (e instanceof Error && e.name === "AbortError");
      return { ok: false, error_code: aborted ? "timeout" : "network_error" };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return { ok: false, error_code: "network_error" };
  }
}

export const NOTICE_TEXT = "Approved, but the draft could not be sent to n8n. Check that n8n is running and the workflows are published.";
