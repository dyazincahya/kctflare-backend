import { resolve4 } from "node:dns/promises";
import { createTransport } from "nodemailer";

const HOST = "smtp.gmail.com";

// Connects, negotiates TLS and quits. No credentials, no message.
// ?ipv4 dials a resolved IPv4 address, for networks without an IPv6 route.
export default {
  async fetch(request) {
    const { searchParams } = new URL(request.url);
    const port = Number(searchParams.get("port"));
    try {
      const [ipv4] = searchParams.has("ipv4") ? await resolve4(HOST) : [];
      await createTransport({
        host: ipv4 ?? HOST,
        tls: { servername: searchParams.get("servername") ?? HOST },
        port,
        secure: port === 465,
        requireTLS: true,
        name: "localhost",
        connectionTimeout: 10_000,
      }).verify();
      return new Response("TLS session established");
    } catch (error) {
      const { code, command, message } = error as { code?: string; command?: string; message: string };
      return Response.json({ code, command, message }, { status: 502 });
    }
  },
} satisfies ExportedHandler;
