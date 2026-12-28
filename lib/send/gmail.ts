import type { GmailCredentials } from "../../config";
import { buildMessage, type OutgoingMail } from "./message";
import type { SendOutcome, SendTransport } from "./transport";

/**
 * The real transport: Gmail's users.messages.send over plain HTTPS. No Google library.
 *
 * It needs one permission, gmail.send, which can send but cannot read, list or delete mail. A token
 * with any other permission is refused, so a wider one is not used by accident.
 * Nothing here logs. Error codes never contain a token, an address or text.
 */
export const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
export const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
export const TOKEN_TIMEOUT_MS = 15_000;
export const SEND_TIMEOUT_MS = 30_000;

type Options = { fetch?: typeof fetch; tokenTimeoutMs?: number; sendTimeoutMs?: number };

export function gmailTransport(creds: GmailCredentials, opts: Options = {}): SendTransport {
  const doFetch = opts.fetch ?? fetch;

  /** Any problem here is a certain failure: the message has not been handed over yet. */
  async function accessToken(): Promise<{ token: string } | { code: string }> {
    let res: Response;
    let body: { access_token?: unknown; scope?: unknown };
    try {
      res = await doFetch(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          refresh_token: creds.refreshToken,
        }).toString(),
        signal: AbortSignal.timeout(opts.tokenTimeoutMs ?? TOKEN_TIMEOUT_MS),
        redirect: "error",
      });
      if (res.status >= 400 && res.status < 500 && res.status !== 429) return { code: "sign_in" };
      if (!res.ok) return { code: "sign_in_unreachable" };
      body = await res.json();
    } catch {
      return { code: "sign_in_unreachable" };
    }
    if (typeof body.access_token !== "string" || !body.access_token) return { code: "sign_in" };
    if (typeof body.scope === "string" && body.scope.trim() !== GMAIL_SEND_SCOPE) return { code: "wrong_scope" };
    return { token: body.access_token };
  }

  return {
    name: "gmail",
    async send(mail: OutgoingMail, stillWanted?: () => boolean): Promise<SendOutcome> {
      let raw: string;
      try {
        raw = Buffer.from(buildMessage(mail)).toString("base64url");
      } catch {
        return { result: "failed", code: "bad_recipient" };
      }
      const auth = await accessToken();
      if ("code" in auth) return { result: "failed", code: auth.code };
      if (stillWanted && !stillWanted()) return { result: "failed", code: "paused" };

      // From here on, no answer means "unknown", not "failed": Gmail may have taken the message.
      let res: Response;
      try {
        res = await doFetch(SEND_URL, {
          method: "POST",
          headers: { Authorization: `Bearer ${auth.token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ raw, threadId: mail.threadId }), // an absent threadId is dropped
          signal: AbortSignal.timeout(opts.sendTimeoutMs ?? SEND_TIMEOUT_MS),
          redirect: "error",
        });
      } catch {
        return { result: "unknown", code: "no_answer" };
      }
      if (res.status >= 400 && res.status < 500) {
        const code = { 401: "sign_in", 403: "not_allowed", 404: "thread_not_found", 429: "gmail_limit" }[res.status] ?? "rejected";
        return { result: "failed", code };
      }
      if (!res.ok) return { result: "unknown", code: "gmail_error" };
      try {
        const body = (await res.json()) as { id?: unknown };
        if (typeof body.id === "string" && body.id) return { result: "sent", messageId: body.id };
      } catch {
        // An unreadable success answer is not proof either way.
      }
      return { result: "unknown", code: "no_message_id" };
    },
  };
}
