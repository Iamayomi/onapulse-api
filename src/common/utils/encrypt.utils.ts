import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "crypto";

/**
 * Symmetric encryption for secrets that must be reversible (tokens, API keys,
 * provider credentials) at rest or in transit between services.
 *
 * Uses AES-256-GCM: 32-byte key derived from the secret via scrypt, random
 * 12-byte IV per message, and a GCM auth tag so tampered payloads fail decryption.
 * Output format is the string `v1:<iv>:<tag>:<ciphertext>` (base64 parts),
 * which round-trips through `decrypt`.
 *
 * Usage:
 *   const secret = EncryptUtils.generateKey();
 *   const sealed = EncryptUtils.encrypt("opaque-secret", secret);
 *   const opened = EncryptUtils.decrypt(sealed, secret);
 */
export class EncryptUtils {
  static readonly ALGORITHM = "aes-256-gcm";
  static readonly VERSION = "v1";
  static readonly IV_BYTES = 12;
  static readonly TAG_BYTES = 16;
  static readonly KEY_BYTES = 32;

  /**
   * Generate a new random 32-byte encryption key as a hex string.
   * Persist it in the environment (e.g. `ENCRYPTION_KEY`); do not roll it
   * lazily once values have been encrypted with it.
   */
  static generateKey(): string {
    return randomBytes(EncryptUtils.KEY_BYTES).toString("hex");
  }

  /**
   * Derive a 32-byte AES key from a passphrase/secret deterministically
   * (scrypt, fixed salt). Uses `process.env.ENCRYPTION_KEY` when `secret`
   * is omitted.
   */
  static deriveKey(secret?: string): Buffer {
    const keySource = secret ?? process.env.ENCRYPTION_KEY;
    if (!keySource) {
      throw new Error(
        "EncryptUtils: no encryption key provided and ENCRYPTION_KEY is not set",
      );
    }
    // Fixed salt is acceptable here: the key itself is the secret and the
    // derived bytes are never stored. scrypt adds cost against brute force.
    return scryptSync(
      keySource,
      "viceversa-encryption-salt",
      EncryptUtils.KEY_BYTES,
    );
  }

  /**
   * Encrypt a plaintext string. Returns `v1:<iv>:<tag>:<ciphertext>`.
   */
  static encrypt(plaintext: string, secret?: string): string {
    const key = EncryptUtils.deriveKey(secret);
    const iv = randomBytes(EncryptUtils.IV_BYTES);
    const cipher = createCipheriv(EncryptUtils.ALGORITHM, key, iv);
    const ciphertext = Buffer.concat([
      cipher.update(plaintext, "utf8"),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();

    return [
      EncryptUtils.VERSION,
      iv.toString("base64"),
      tag.toString("base64"),
      ciphertext.toString("base64"),
    ].join(":");
  }

  /**
   * Decrypt a `v1:<iv>:<tag>:<ciphertext>` string produced by `encrypt`.
   * Throws when the payload is malformed, the version/tag is invalid, or the
   * key does not match (GCM auth check).
   */
  static decrypt(payload: string, secret?: string): string {
    const parts = payload.split(":");
    if (parts.length !== 4 || parts[0] !== EncryptUtils.VERSION) {
      throw new Error(
        "EncryptUtils: malformed or unsupported encrypted payload",
      );
    }
    const [, ivB64, tagB64, dataB64] = parts;

    const key = EncryptUtils.deriveKey(secret);
    const decipher = createDecipheriv(
      EncryptUtils.ALGORITHM,
      key,
      Buffer.from(ivB64, "base64"),
    );
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));

    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(dataB64, "base64")),
      decipher.final(),
    ]);
    return plaintext.toString("utf8");
  }
}
