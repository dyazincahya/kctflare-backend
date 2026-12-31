const encoder = new TextEncoder();
const VERSION = "v1";
const IV_BYTES = 12;

function hkdf(purpose: string) {
  return { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: encoder.encode(`kctflare/${purpose}/${VERSION}`) };
}

function importSecret(appSecret: string) {
  return crypto.subtle.importKey("raw", encoder.encode(appSecret), "HKDF", false, ["deriveBits", "deriveKey"]);
}

/** Signing secret for the auth library, independent of the encryption key. */
export async function deriveAuthSecret(appSecret: string): Promise<string> {
  const bits = await crypto.subtle.deriveBits(hkdf("auth"), await importSecret(appSecret), 256);
  return Buffer.from(bits).toString("base64");
}

async function deriveEncryptionKey(appSecret: string) {
  return crypto.subtle.deriveKey(hkdf("encryption"), await importSecret(appSecret), { name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
}

/**
 * Encrypts a stored credential. `context` identifies the row and column, so a ciphertext
 * copied to another row cannot be decrypted there.
 */
export async function encrypt(appSecret: string, plaintext: string, context: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(context) },
    await deriveEncryptionKey(appSecret),
    encoder.encode(plaintext),
  );
  return [VERSION, Buffer.from(iv).toString("base64"), Buffer.from(ciphertext).toString("base64")].join(".");
}

/** Throws when the value was altered, belongs to another context, or was encrypted with another APP_SECRET. */
export async function decrypt(appSecret: string, value: string, context: string): Promise<string> {
  const [version, iv, ciphertext] = value.split(".");
  if (version !== VERSION || !iv || !ciphertext) throw new Error("Unsupported ciphertext format");
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: Buffer.from(iv, "base64"), additionalData: encoder.encode(context) },
    await deriveEncryptionKey(appSecret),
    Buffer.from(ciphertext, "base64"),
  );
  return new TextDecoder().decode(plaintext);
}
