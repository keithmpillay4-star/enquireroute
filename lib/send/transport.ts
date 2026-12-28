import { randomUUID } from "node:crypto";
import type { OutgoingMail } from "./message";

/**
 * What happened to one message. There are three answers, not two:
 *  sent     the provider accepted it and gave an id
 *  failed   it certainly did not go out, so trying again is safe
 *  unknown  no clear answer after the message was handed over: it may have gone out
 */
export type SendOutcome =
  | { result: "sent"; messageId: string }
  | { result: "failed"; code: string }
  | { result: "unknown"; code: string };

export interface SendTransport {
  readonly name: "mock" | "gmail";
  /** `stillWanted` is asked as late as possible: false means do not send ("paused"). */
  send(mail: OutgoingMail, stillWanted?: () => boolean): Promise<SendOutcome>;
}

/** Test mode and automated tests. Sends nothing, stores nothing, and makes no network call. */
export function mockTransport(answer?: (mail: OutgoingMail) => SendOutcome | Promise<SendOutcome>): SendTransport {
  return {
    name: "mock",
    send: async (mail) => (answer ? answer(mail) : { result: "sent", messageId: `mock-${randomUUID()}` }),
  };
}
