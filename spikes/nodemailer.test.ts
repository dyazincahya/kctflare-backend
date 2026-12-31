import { createTransport } from "nodemailer";
import { describe, expect, inject, it } from "vitest";

function send(to: string, { user = "good", port = inject("smtpPort"), requireTLS = false } = {}) {
  return createTransport({
    host: "127.0.0.1",
    port,
    name: "localhost",
    requireTLS,
    auth: { user, pass: "spike" },
    connectionTimeout: 1000,
    socketTimeout: 1000,
  }).sendMail({ from: "app@example.com", to, subject: "Tes", text: "Halo" });
}

describe("nodemailer", () => {
  it("delivers a message", async () => {
    expect((await send("ok@example.com")).accepted).toEqual(["ok@example.com"]);
  });
  it("reports rejected credentials", () =>
    expect(send("ok@example.com", { user: "bad" })).rejects.toMatchObject({ code: "EAUTH", responseCode: 535 }));
  it("reports a rejected recipient", () =>
    expect(send("reject@example.com")).rejects.toMatchObject({ code: "EENVELOPE", responseCode: 550 }));
  it("reports a quota error", () =>
    expect(send("quota@example.com")).rejects.toMatchObject({ code: "EMESSAGE", responseCode: 452 }));
  it("times out when the result after DATA is unknown", () =>
    expect(send("hang@example.com")).rejects.toMatchObject({ code: "ETIMEDOUT" }));
  it("fails when the server is unreachable", () =>
    expect(send("ok@example.com", { port: 1 })).rejects.toMatchObject({ command: "CONN" }));

  it("refuses to authenticate without TLS when requireTLS is set", () =>
    expect(send("leak@example.com", { requireTLS: true })).rejects.toMatchObject({ command: "STARTTLS" }));
});
