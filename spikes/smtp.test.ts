import { describe, expect, inject, it } from "vitest";
import { LogLevel, WorkerMailer } from "worker-mailer";

function send(to: string, username = "good", port = inject("smtpPort")) {
  return WorkerMailer.send(
    {
      host: "127.0.0.1",
      port,
      startTls: true,
      authType: "plain",
      credentials: { username, password: "spike" },
      logLevel: LogLevel.NONE,
      responseTimeoutMs: 1000,
      socketTimeoutMs: 1000,
    },
    { from: "app@example.com", to, subject: "Tes", text: "Halo" },
  );
}

describe("worker-mailer", () => {
  it("delivers a message", () => expect(send("ok@example.com")).resolves.toBeUndefined());
  it("reports rejected credentials with the SMTP code", () =>
    expect(send("ok@example.com", "bad")).rejects.toThrow(/535/));
  it("reports a rejected recipient with the SMTP code", () =>
    expect(send("reject@example.com")).rejects.toThrow(/550/));
  it("reports a quota error with the SMTP code", () => expect(send("quota@example.com")).rejects.toThrow(/452/));
  it("times out when the result after DATA is unknown", () =>
    expect(send("hang@example.com")).rejects.toThrow(/Timeout/));
  it("fails when the server is unreachable", () => expect(send("ok@example.com", "good", 1)).rejects.toThrow());

  it("SECURITY: sends the password in cleartext if the server does not offer STARTTLS", () =>
    expect(send("leak@example.com")).rejects.toThrow(/cleartext-auth=true/));
});
