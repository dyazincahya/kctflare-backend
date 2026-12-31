import { createServer, type Socket } from "node:net";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  interface ProvidedContext {
    smtpPort: number;
  }
}

// Plaintext SMTP server that never offers STARTTLS. Behaviour is chosen by username or recipient.
function handle(socket: Socket) {
  let authenticated = false;
  let readingBody = false;
  let recipient = "";
  let buffer = "";
  const reply = (line: string) => socket.write(`${line}\r\n`);

  reply("220 spike");
  socket.on("error", () => socket.destroy());
  socket.on("data", (chunk) => {
    buffer += chunk.toString();
    if (readingBody) {
      if (!buffer.endsWith("\r\n.\r\n")) return;
      buffer = "";
      readingBody = false;
      if (recipient.startsWith("hang")) return;
      if (recipient.startsWith("quota")) return reply("452 4.2.2 quota exceeded");
      return reply("250 queued");
    }
    let end: number;
    while ((end = buffer.indexOf("\r\n")) >= 0) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (line.startsWith("EHLO")) reply("250-spike\r\n250 AUTH PLAIN LOGIN");
      else if (line.startsWith("AUTH PLAIN")) {
        const user = Buffer.from(line.slice(11), "base64").toString().split("\0")[1];
        authenticated = user !== "bad";
        reply(authenticated ? "235 ok" : "535 5.7.8 bad credentials");
      } else if (line.startsWith("RCPT")) {
        recipient = line.slice(line.indexOf("<") + 1);
        if (recipient.startsWith("reject")) reply("550 5.1.1 no such user");
        else if (recipient.startsWith("leak")) reply(`550 cleartext-auth=${authenticated}`);
        else reply("250 ok");
      } else if (line === "DATA") {
        readingBody = true;
        reply("354 go");
      } else if (line === "QUIT") {
        reply("221 bye");
        socket.end();
      } else if (line === "STARTTLS") reply("502 not supported");
      else reply("250 ok");
    }
  });
}

export default async function setup({ provide }: TestProject) {
  const server = createServer(handle);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("SMTP spike server has no port");
  provide("smtpPort", address.port);
  return () => server.close();
}
