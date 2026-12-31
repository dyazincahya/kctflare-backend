import { describe, expect, it } from "vitest";
import { buildMime } from "../src/modules/email/mime";
import { sendSmtp, type SmtpAccount } from "../src/modules/email/smtp";
import type { OutgoingEmail } from "../src/modules/email/types";

const account: SmtpAccount = { host: "smtp.example.com", port: 587, username: "kct", password: "rahasia-smtp" };
const email: OutgoingEmail = { id: "id-1", from: { name: "KCT", address: "noreply@example.com" }, to: "budi@example.com", subject: "Kode verifikasi", text: "Kode: 123456" };

interface Script {
  /** Replies by the start of the command. "BODY" is the message, "CONNECT" the greeting. null never answers, "" closes. */
  [command: string]: string | null;
}

/** A mail server in memory. Records each command with whether it arrived over TLS. */
function server(script: Script = {}, { fails = false } = {}) {
  const heard: { line: string; secure: boolean }[] = [];
  let options: SocketOptions | undefined;
  const session = (secure: boolean): Socket => {
    let out!: ReadableStreamDefaultController<Uint8Array>;
    let body = false;
    const reply = (key: string, fallback: string) => {
      const text = key in script ? script[key]! : fallback;
      if (text === "") out.close();
      // Split, because replies arrive in arbitrary pieces.
      else if (text !== null) for (const part of `${text}\r\n`.match(/[^]{1,7}/g)!) out.enqueue(new TextEncoder().encode(part));
    };
    const readable = new ReadableStream<Uint8Array>({ start: (controller) => void (out = controller) });
    const writable = new WritableStream<Uint8Array>({
      write(chunk) {
        const line = new TextDecoder().decode(chunk);
        heard.push({ line, secure });
        if (body) {
          body = false;
          return reply("BODY", "250 2.0.0 queued");
        }
        const key = /^(EHLO|STARTTLS|AUTH PLAIN|AUTH LOGIN|MAIL|RCPT|DATA)/.exec(line)?.[0] ?? "LOGIN DATA";
        const defaults: Record<string, string> = {
          EHLO: secure ? "250-smtp.example.com\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME" : "250-smtp.example.com\r\n250 STARTTLS",
          STARTTLS: "220 go", "AUTH PLAIN": "235 ok", "AUTH LOGIN": "334 VXNlcm5hbWU6", MAIL: "250 ok", RCPT: "250 ok", DATA: "354 go",
          "LOGIN DATA": heard.filter(({ line: earlier }) => !/^[A-Z]+[ \r]/.test(earlier)).length > 1 ? "235 ok" : "334 UGFzc3dvcmQ6",
        };
        if (key === "DATA" && (script.DATA ?? "354").startsWith("354")) body = true;
        reply(secure && key === "EHLO" && "EHLO TLS" in script ? "EHLO TLS" : key, defaults[key]!);
      },
    });
    if (!secure || options?.secureTransport === "on") reply("CONNECT", "220 ready");
    return {
      readable, writable, closed: new Promise(() => {}), opened: fails ? Promise.reject(new Error("refused")) : Promise.resolve({}),
      close: async () => {}, startTls: () => session(true), upgraded: false, secureTransport: options!.secureTransport,
    } as unknown as Socket;
  };
  const connect = ((_address: SocketAddress, given: SocketOptions) => {
    options = given;
    return session(given.secureTransport === "on");
  }) as unknown as typeof import("cloudflare:sockets").connect;
  return { connect, heard, lines: () => heard.map(({ line }) => line), options: () => options };
}

const send = (script?: Script, change: Partial<SmtpAccount> = {}, fails = false) => {
  const target = server(script, { fails });
  return { ...target, result: sendSmtp({ ...account, ...change }, email, target.connect, 100) };
};
const secrets = (lines: { line: string }[]) => lines.filter(({ line }) => line.startsWith("AUTH") || line.includes(Buffer.from("rahasia-smtp").toString("base64")));

describe("conversation", () => {
  it.each([465, 587] as const)("delivers on port %i with the password only over TLS", async (port) => {
    const { result, heard, options } = send({}, { port });
    expect(await result).toEqual({ outcome: "sent", detail: "Terkirim" });
    expect(options()!.secureTransport).toBe(port === 465 ? "on" : "starttls");
    const authenticated = heard.find(({ line }) => line.startsWith("AUTH"))!;
    expect(authenticated).toEqual({ line: `AUTH PLAIN ${btoa("\0kct\0rahasia-smtp")}\r\n`, secure: true });
    expect(heard.at(-1)!.line).toMatch(/\r\n\.\r\n$/);
    expect(heard.filter(({ secure }) => !secure).map(({ line }) => line.trim())).toEqual(port === 465 ? [] : ["EHLO example.com", "STARTTLS"]);
  });

  it("supports servers that only offer AUTH LOGIN", async () => {
    const { result, lines } = send({ "EHLO TLS": "250-x\r\n250 AUTH LOGIN" });
    expect((await result).outcome).toBe("sent");
    expect(lines()).toEqual(expect.arrayContaining([`${btoa("kct")}\r\n`, `${btoa("rahasia-smtp")}\r\n`]));
  });

  it("never signs in without TLS", async () => {
    for (const script of [{ EHLO: "250-x\r\n250 AUTH PLAIN LOGIN" }, { STARTTLS: "454 not available" }, { STARTTLS: "220 go\r\n250 injected" }] as Script[]) {
      const { result, heard } = send(script);
      expect((await result).outcome).not.toBe("sent");
      expect(secrets(heard)).toEqual([]);
    }
  });
});

describe("results", () => {
  const cases: [string, Script, object][] = [
    ["wrong password", { "AUTH PLAIN": "535 5.7.8 bad" }, { outcome: "auth_failed" }],
    ["sign-in temporarily down", { "AUTH PLAIN": "454 4.7.0 later" }, { outcome: "unavailable" }],
    ["sender not allowed", { MAIL: "553 5.7.1 not yours" }, { outcome: "auth_failed" }],
    ["unknown recipient", { RCPT: "550-5.1.1 no such\r\n550 5.1.1 user" }, { outcome: "recipient_rejected" }],
    ["recipient's mailbox is full", { RCPT: "552 5.2.2 mailbox quota exceeded, sending limit" }, { outcome: "recipient_rejected" }],
    ["greylisting", { RCPT: "451 4.7.1 try later" }, { outcome: "rate_limited", retryAfterSeconds: 60 }],
    ["relay denied", { RCPT: "550 5.7.1 relay denied" }, { outcome: "unavailable" }],
    ["sending limit", { BODY: "550-5.4.5 Daily user sending\r\n550 5.4.5 limit exceeded" }, { outcome: "quota_exhausted", period: "day" }],
    ["sending limit at sign-in", { MAIL: "450 daily sending quota exceeded" }, { outcome: "quota_exhausted", period: "day" }],
    ["content refused", { BODY: "554 5.6.0 spam" }, { outcome: "unavailable" }],
    ["shutting down", { DATA: "421 bye" }, { outcome: "unavailable" }],
    ["lost before the message", { DATA: "" }, { outcome: "unavailable" }],
    ["silent before the message", { MAIL: null }, { outcome: "unavailable" }],
    ["lost after the message", { BODY: "" }, { outcome: "unknown" }],
    ["silent after the message", { BODY: null }, { outcome: "unknown" }],
    ["not a mail server", { CONNECT: "HTTP/1.1 400 Bad Request" }, { outcome: "unavailable" }],
  ];
  it.each(cases)("%s", async (_name, script, expected) => {
    const result = await send(script).result;
    expect(result).toMatchObject(expected);
    // Our wording only: a server's text could contain anything.
    expect(result.detail).not.toMatch(/bad|such|spam|later|bye|exceeded|rahasia/);
  });

  it("reports an unreachable server", async () => {
    expect((await send({}, {}, true).result).outcome).toBe("unavailable");
  });
});

describe("message", () => {
  it("refuses control characters in every address and header", async () => {
    const target = server();
    for (const bad of ["a@example.com\r\nRCPT TO:<x@example.com>", "a\n@example.com", "a\0@example.com"]) {
      await expect(sendSmtp(account, { ...email, to: bad }, target.connect)).rejects.toThrow(/control characters/);
      await expect(sendSmtp(account, { ...email, from: { ...email.from, address: bad } }, target.connect)).rejects.toThrow(/control characters/);
      await expect(sendSmtp(account, { ...email, from: { ...email.from, name: bad } }, target.connect)).rejects.toThrow(/control characters/);
      await expect(sendSmtp(account, { ...email, subject: bad }, target.connect)).rejects.toThrow(/control characters/);
      await expect(sendSmtp({ ...account, host: bad }, email, target.connect)).rejects.toThrow(/control characters/);
    }
    expect(target.heard).toEqual([]);
  });

  it("encodes other alphabets, long text and lone dots", () => {
    const text = `Halo é\n.\n${"x".repeat(2000)}`;
    const name = "Toko Kopi Café 咖啡店 ".repeat(5).trim();
    const mime = buildMime({ ...email, from: { ...email.from, name }, text }, new Date("2026-12-28T00:00:00Z"));
    const [head, body] = mime.split("\r\n\r\n") as [string, string];
    for (const line of mime.split("\r\n")) expect(line.length).toBeLessThanOrEqual(76);
    expect(mime).toMatch(/^[\x20-\x7e\r\n]*$/);
    const decoded = [...head.split("\r\nTo:")[0]!.matchAll(/=\?utf-8\?B\?(.*?)\?=/g)].map(([, word]) => Buffer.from(word!, "base64").toString()).join("");
    expect(decoded).toBe(name);
    expect(Buffer.from(body, "base64").toString()).toBe(text.replaceAll("\n", "\r\n"));
    expect(head).toContain("Date: Mon, 28 Dec 2026 00:00:00 +0000");
  });
});
