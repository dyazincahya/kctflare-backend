import { connect } from "cloudflare:sockets";

// Raw TLS check through cloudflare:sockets, the API worker-mailer uses. No credentials, no message.
export default {
  async fetch(request) {
    const { searchParams } = new URL(request.url);
    const hostname = searchParams.get("host")!;
    const port = Number(searchParams.get("port"));
    let socket = connect({ hostname, port }, { secureTransport: port === 465 ? "on" : "starttls", allowHalfOpen: false });
    try {
      await socket.opened;
      if (port === 587) {
        const reader = socket.readable.getReader();
        const writer = socket.writable.getWriter();
        const command = async (line: string) => {
          await writer.write(new TextEncoder().encode(`${line}\r\n`));
          await reader.read();
        };
        await reader.read();
        await command("EHLO localhost");
        await command("STARTTLS");
        reader.releaseLock();
        writer.releaseLock();
        socket = socket.startTls();
        await socket.opened;
        await socket.writable.getWriter().write(new TextEncoder().encode("EHLO localhost\r\n"));
      }
      const { value } = await socket.readable.getReader().read();
      return new Response(new TextDecoder().decode(value).slice(0, 40));
    } catch (error) {
      return new Response((error as Error).message, { status: 502 });
    }
  },
} satisfies ExportedHandler;
