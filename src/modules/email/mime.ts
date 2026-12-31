import type { OutgoingEmail } from "./types";

/** Longest input per encoded word, so that a line with its header name stays within 76 characters (RFC 2047). */
const ENCODED_WORD_BYTES = 39;

/** Text for a header, as encoded words unless it is plain ASCII letters, digits and simple punctuation. */
function headerText(value: string) {
  if (/^[\w .,-]*$/.test(value) && value.length <= 60) return value.includes(",") ? `"${value}"` : value;
  const words = [""];
  for (const character of value) {
    if (Buffer.byteLength(words.at(-1)! + character) > ENCODED_WORD_BYTES) words.push("");
    words[words.length - 1] += character;
  }
  return words.map((word) => `=?utf-8?B?${Buffer.from(word).toString("base64")}?=`).join("\r\n ");
}

/** Throws on characters that could end a header or an SMTP command and start another. */
export function assertSingleLine(...values: string[]) {
  if (values.some((value) => /\p{Cc}/u.test(value))) throw new TypeError("Email fields must not contain control characters");
}

/** The body is base64, so no line can be too long or be mistaken for the end of the message. */
export function buildMime({ id, from, to, subject, text }: OutgoingEmail, now = new Date()): string {
  assertSingleLine(id, from.name, from.address, to, subject);
  return [
    `From: ${from.name && `${headerText(from.name)}\r\n `}<${from.address}>`,
    `To: <${to}>`,
    `Subject: ${headerText(subject)}`,
    `Date: ${now.toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${id}@${from.address.split("@")[1]}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    ...Buffer.from(text.replaceAll(/\r?\n/g, "\r\n")).toString("base64").match(/.{1,76}/g)!,
    "",
  ].join("\r\n");
}
