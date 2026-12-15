import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";

const MIN_KEY_LENGTH = 32;

function deriveKey(secret: string): Buffer {
  // 32-byte key for AES-256-GCM derived from the configured secret.
  return createHash("sha256").update(secret, "utf8").digest();
}

function getSecret(): string {
  const secret = process.env.ENCRYPTION_KEY;
  if (!secret) {
    throw new Error("ENCRYPTION_KEY is not set; cannot protect source credentials.");
  }
  if (secret.length < MIN_KEY_LENGTH) {
    throw new Error(
      `ENCRYPTION_KEY must be at least ${MIN_KEY_LENGTH} characters (got ${secret.length}).`,
    );
  }
  return secret;
}

export interface EncryptedPayload {
  ciphertext: string; // base64(iv.ciphertext.tag)
  keyVersion: string;
}

/**
 * Encrypt a plaintext secret using AES-256-GCM.
 * Returns a compact base64 payload (iv + tag + ciphertext) and a key version
 * marker so future key rotation can be supported.
 */
export function encryptSecret(plaintext: string): EncryptedPayload {
  const key = deriveKey(getSecret());
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  // pack: [iv(12)][tag(16)][ciphertext]
  const packed = Buffer.concat([iv, tag, enc]).toString("base64");
  return { ciphertext: packed, keyVersion: "v1" };
}

/**
 * Decrypt a payload produced by encryptSecret. NEVER log the result.
 */
export function decryptSecret(payload: string): string {
  const key = deriveKey(getSecret());
  const buf = Buffer.from(payload, "base64");
  if (buf.length < 12 + 16 + 1) {
    throw new Error("Encrypted secret payload is invalid.");
  }
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const enc = buf.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const dec = Buffer.concat([decipher.update(enc), decipher.final()]);
  return dec.toString("utf8");
}

/** Mask a secret for safe display/logging (no raw value). */
export function redactSecret(_value?: string | null): string {
  return "[REDACTED]";
}
