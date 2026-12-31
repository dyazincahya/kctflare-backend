import { expect, it } from "vitest";
import devVarsExample from "../.dev.vars.example?raw";
import { decrypt, deriveAuthSecret, encrypt } from "../src/platform/crypto";
import { appSecretProblem, EXAMPLE_APP_SECRET } from "../src/platform/env";

const SECRET = "a-valid-secret-that-is-longer-than-32-characters";
const CONTEXT = "email_provider:1:credential";

it("rejects a missing, short or example APP_SECRET without revealing it", () => {
  for (const secret of [undefined, "", " ".repeat(40), "too-short-value", EXAMPLE_APP_SECRET]) {
    const problem = appSecretProblem(secret);
    expect(problem).toBeTruthy();
    if (secret?.trim()) expect(problem).not.toContain(secret);
  }
  expect(appSecretProblem(SECRET)).toBeNull();
});

it("rejects the value published in .dev.vars.example", () => {
  expect(devVarsExample).toContain(`APP_SECRET=${EXAMPLE_APP_SECRET}`);
});

it("decrypts what it encrypted and never repeats a ciphertext", async () => {
  const first = await encrypt(SECRET, "kata sandi ✓", CONTEXT);
  expect(first).toMatch(/^v1\./);
  expect(await encrypt(SECRET, "kata sandi ✓", CONTEXT)).not.toBe(first);
  expect(await decrypt(SECRET, first, CONTEXT)).toBe("kata sandi ✓");
});

it("rejects an altered ciphertext, another row and another secret", async () => {
  const value = await encrypt(SECRET, "credential", CONTEXT);
  const [version, iv, ciphertext] = value.split(".") as [string, string, string];
  const bytes = Buffer.from(ciphertext, "base64");
  bytes[0]! ^= 1;

  await expect(decrypt(SECRET, [version, iv, bytes.toString("base64")].join("."), CONTEXT)).rejects.toThrow();
  await expect(decrypt(SECRET, value, "email_provider:2:credential")).rejects.toThrow();
  await expect(decrypt(`${SECRET}-other`, value, CONTEXT)).rejects.toThrow();
  await expect(decrypt(SECRET, value.replace("v1", "v2"), CONTEXT)).rejects.toThrow("Unsupported");
});

it("derives a stable auth secret that differs from APP_SECRET", async () => {
  const derived = await deriveAuthSecret(SECRET);
  expect(derived).toBe(await deriveAuthSecret(SECRET));
  expect(derived).not.toBe(await deriveAuthSecret(`${SECRET}-other`));
  expect(derived).not.toContain(SECRET);
});
