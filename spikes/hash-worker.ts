import { hashPassword } from "better-auth/crypto";

export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/hash") await hashPassword("rahasia123");
    return new Response("ok");
  },
} satisfies ExportedHandler;
