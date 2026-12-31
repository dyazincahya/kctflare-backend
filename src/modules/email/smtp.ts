import { connect } from "cloudflare:sockets";
import { assertSingleLine, buildMime } from "./mime";
import type { OutgoingEmail, SendResult } from "./types";

const TIMEOUT_MS = 30_000;
const MAX_REPLY_CHARS = 64 * 1024;

export interface SmtpAccount {
  host: string;
  /** 465 starts with TLS. 587 upgrades with STARTTLS before anything else is said. */
  port: 465 | 587;
  username: string;
  password: string;
}

type Stage = "connect" | "auth" | "sender" | "recipient" | "data" | "submitted";
interface Reply {
  code: number;
  text: string;
}

/** Ends the conversation with a known result. */
class Stopped extends Error {
  constructor(readonly result: SendResult) {
    super(result.detail);
  }
}
const stop = (outcome: "auth_failed" | "unavailable", detail: string) => new Stopped({ outcome, detail });

/**
 * Sends one email over its own connection. The password is only ever sent over TLS with a
 * certificate that matches `host`; a server without it is refused.
 */
export async function sendSmtp(account: SmtpAccount, email: OutgoingEmail, open: typeof connect = connect, timeoutMs = TIMEOUT_MS): Promise<SendResult> {
  assertSingleLine(account.host);
  const mime = buildMime(email);
  let stage = "connect" as Stage;
  let connection: Connection | undefined;
  let timer: ReturnType<typeof setTimeout>;

  const converse = async (): Promise<SendResult> => {
    const { host: hostname, port } = account;
    connection = new Connection(open({ hostname, port }, { secureTransport: port === 465 ? "on" : "starttls", allowHalfOpen: false }));
    const greet = `EHLO ${email.from.address.split("@")[1]}`;
    const expect = async (command: string | null, code: number) => {
      const reply = await connection!.exchange(command);
      if (reply.code !== code) throw new Stopped(explain(stage, reply));
      return reply;
    };

    await connection.opened();
    await expect(null, 220);
    let { text: features } = await expect(greet, 250);
    if (port === 587) {
      if (!/^STARTTLS\b/im.test(features)) throw stop("auth_failed", "Server tidak menawarkan STARTTLS. Password tidak dikirim");
      await expect("STARTTLS", 220);
      await connection.startTls();
      ({ text: features } = await expect(greet, 250));
    }

    stage = "auth";
    const methods = /^AUTH[ =](.*)$/im.exec(features)?.[1]?.toUpperCase().split(/\s+/) ?? [];
    const base64 = (value: string) => Buffer.from(value).toString("base64");
    if (methods.includes("PLAIN")) {
      await expect(`AUTH PLAIN ${base64(`\0${account.username}\0${account.password}`)}`, 235);
    } else if (methods.includes("LOGIN")) {
      await expect("AUTH LOGIN", 334);
      await expect(base64(account.username), 334);
      await expect(base64(account.password), 235);
    } else throw stop("auth_failed", "Server tidak menerima login dengan username dan password");

    stage = "sender";
    await expect(`MAIL FROM:<${email.from.address}>`, 250);
    stage = "recipient";
    const recipient = await connection.exchange(`RCPT TO:<${email.to}>`);
    if (recipient.code !== 250 && recipient.code !== 251) throw new Stopped(explain(stage, recipient));
    stage = "data";
    await expect("DATA", 354);
    // From here a lost connection no longer tells whether the server accepted the email.
    stage = "submitted";
    await expect(`${mime}.`, 250);
    return { outcome: "sent", detail: "Terkirim" };
  };

  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("SMTP timeout")), timeoutMs);
    });
    return await Promise.race([converse(), timeout]);
  } catch (error) {
    if (error instanceof Stopped) return error.result;
    return stage === "submitted"
      ? { outcome: "unknown", detail: "Server tidak menjawab setelah menerima email, hasil tidak pasti" }
      : { outcome: "unavailable", detail: stage === "connect" ? "Server tidak dapat dihubungi dengan koneksi aman" : "Koneksi ke server terputus" };
  } finally {
    clearTimeout(timer!);
    connection?.close();
  }
}

function explain(stage: Stage, { code, text }: Reply): SendResult {
  const temporary = code < 500;
  // 5.4.5 is Gmail's sending limit. x.2.x is the recipient's own mailbox being full, not ours.
  if (/\b[45]\.4\.5\b|\b(daily|sending|outgoing)\b.{0,40}\b(limit|quota)\b/i.test(text) && !/\b[45]\.2\.\d|mailbox/i.test(text))
    return { outcome: "quota_exhausted", period: "day", detail: `Batas kirim server tercapai (${code})` };
  if (code === 421) return { outcome: "unavailable", detail: "Server sedang tidak melayani (421)" };
  switch (stage) {
    case "auth":
      return temporary
        ? { outcome: "unavailable", detail: `Login sedang tidak dapat diproses server (${code})` }
        : { outcome: "auth_failed", detail: `Username atau password ditolak server (${code})` };
    case "sender":
      return temporary
        ? { outcome: "unavailable", detail: `Server menunda pengiriman (${code})` }
        : { outcome: "auth_failed", detail: `Alamat pengirim ditolak server (${code})` };
    case "recipient":
      // Usually greylisting: the same server accepts the address a little later.
      if (temporary) return { outcome: "rate_limited", retryAfterSeconds: 60, detail: `Server meminta mencoba lagi untuk penerima ini (${code})` };
      return /\b5\.7\.\d|relay/i.test(text)
        ? { outcome: "unavailable", detail: `Server menolak meneruskan email (${code})` }
        : { outcome: "recipient_rejected", detail: `Alamat penerima ditolak (${code})` };
    default:
      return { outcome: "unavailable", detail: `Server menolak email (${code})` };
  }
}

class Connection {
  private reader;
  private writer;
  private decoder = new TextDecoder();
  private buffer = "";

  constructor(private socket: Socket) {
    this.socket.closed.catch(() => {});
    this.reader = this.socket.readable.getReader();
    this.writer = this.socket.writable.getWriter();
  }

  opened = () => this.socket.opened;

  async startTls() {
    // Text sent before the upgrade is not authenticated and must not be read as part of it.
    if (this.buffer) throw new Error("Unexpected data before TLS");
    this.reader.releaseLock();
    this.writer.releaseLock();
    this.socket = this.socket.startTls();
    this.socket.closed.catch(() => {});
    this.reader = this.socket.readable.getReader();
    this.writer = this.socket.writable.getWriter();
    await this.socket.opened;
  }

  /** Sends a command (null only listens) and returns the full reply without its codes. */
  async exchange(command: string | null): Promise<Reply> {
    if (command !== null) await this.writer.write(new TextEncoder().encode(`${command}\r\n`));
    const lines: string[] = [];
    for (;;) {
      const line = await this.readLine();
      const match = /^(\d{3})([ -]?)(.*)$/.exec(line);
      if (!match) throw new Error("Malformed SMTP reply");
      lines.push(match[3]!);
      if (match[2] !== "-") return { code: Number(match[1]), text: lines.join("\n") };
      if (lines.length > 100) throw new Error("SMTP reply too long");
    }
  }

  private async readLine(): Promise<string> {
    let end: number;
    while ((end = this.buffer.indexOf("\n")) < 0) {
      if (this.buffer.length > MAX_REPLY_CHARS) throw new Error("SMTP reply too long");
      const { value, done } = await this.reader.read();
      if (done) throw new Error("SMTP connection closed");
      this.buffer += this.decoder.decode(value, { stream: true });
    }
    const line = this.buffer.slice(0, end).replace(/\r$/, "");
    this.buffer = this.buffer.slice(end + 1);
    return line;
  }

  close() {
    this.reader.cancel().catch(() => {});
    this.socket.close().catch(() => {});
  }
}
