import { isMessageId, isSingleEmail } from "../email-address";

/** Everything a transport may use. Built from the stored enquiry only (lib/send/service.ts). */
export type OutgoingMail = {
  to: string;
  subject: string;
  text: string;
  /** Mail thread to reply in. */
  threadId?: string;
  /** Message-ID header of the customer's email. */
  inReplyTo?: string;
};

/** One plain address that can receive mail. Reserved ".invalid" stand-ins are refused. */
export function canReceiveMail(address: string): boolean {
  return isSingleEmail(address) && !/\.invalid$/i.test(address.trim());
}

const oneLine = (s: string) => s.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();

/** RFC 2047: a header with anything beyond plain ASCII becomes UTF-8 base64 words of 75 characters or less. */
export function encodeHeader(value: string): string {
  const s = oneLine(value);
  // Long or non-ASCII text, and text that already looks encoded, goes through the encoder.
  if (/^[\x20-\x7e]*$/.test(s) && s.length <= 900 && !s.includes("=?")) return s;
  const words: string[] = [];
  let chunk = "";
  for (const ch of s) {
    if (Buffer.byteLength(chunk + ch) > 45) {
      words.push(chunk);
      chunk = "";
    }
    chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w).toString("base64")}?=`).join("\r\n ");
}

/** A plain-text email. From is left out: Gmail fills in the signed-in account. */
export function buildMessage(mail: OutgoingMail): string {
  if (!canReceiveMail(mail.to)) throw new Error("bad recipient");
  const headers = [`To: ${mail.to.trim()}`, `Subject: ${encodeHeader(mail.subject)}`];
  if (mail.inReplyTo && isMessageId(mail.inReplyTo)) headers.push(`In-Reply-To: ${mail.inReplyTo}`, `References: ${mail.inReplyTo}`);
  headers.push("MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64");
  const body = Buffer.from(mail.text.replace(/\r\n|\r|\n/g, "\r\n")).toString("base64").replace(/.{76}(?=.)/g, "$&\r\n");
  return `${headers.join("\r\n")}\r\n\r\n${body}\r\n`;
}
