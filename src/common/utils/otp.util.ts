import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { randomInt, createHmac, timingSafeEqual } from "crypto";
import { OtpType } from "../enums/otp.enum";
import { StructuredLogger } from "../logging/structured-logger";

/**
 * Default OTP configuration
 */
export const DEFAULT_OTP_LENGTH = 6;
export const DEFAULT_OTP_LIFETIME_MS = 10 * 60 * 1000;

/**
 * OTP codes are protected with a keyed MAC, not a slow key-derivation hash.
 *
 * A 6-digit code has only 10^6 (~2^20) candidates, so a cost-based KDF buys
 * almost nothing: at ~1 ms/guess a database dump is exhaustively searchable
 * offline, and on a GPU in seconds. The KDF cost is a constant factor — the
 * tiny search space is the problem, and cost cannot fix it. `max_attempts` and
 * the TTL do not help either, because an offline attacker never touches them.
 * The real exposure is that a dump allows one pre-computation pass over *every*
 * pending code for *every* user at once, collapsing per-user rate limits and
 * per-code expiry simultaneously.
 *
 * An HMAC closes that hole because the key, not the input space, is the secret.
 * It stays deterministic, so `where: { code }` lookups remain possible, and
 * one-way, so there is no plaintext-leak liability the way reversible AES would
 * create. Cost is now ~1 microsecond, so the async signatures are kept only for
 * call-site compatibility — nothing here is CPU-bound off the event loop.
 */
export const OTP_HMAC_ALGORITHM = "sha256";

/** HMAC-SHA256 hex digest length; a stored value is exactly this many chars. */
export const OTP_DIGEST_LENGTH = 64;

/**
 * Minimum `ENCRYPTION_KEY` length. Without a key of real entropy the HMAC
 * degrades to a plain unkeyed hash, which is brute-forceable offline — so a
 * short or missing key must fail loudly rather than silently weaken the scheme.
 */
export const MIN_ENCRYPTION_KEY_LENGTH = 32;

/**
 * Alphabetic OTP character set (uppercase letters only)
 */
export const ALPHABETIC_OTP_CHARSET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * Alphanumeric OTP character set (digits + uppercase letters)
 */
export const ALPHANUMERIC_OTP_CHARSET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * OTP Utilities
 * Generate and manage one-time codes
 */
@Injectable()
export class OtpUtil {
  private readonly logger = new StructuredLogger(OtpUtil.name);

  constructor(private readonly configService: ConfigService) {}

  /**
   * Generate a 6-letter alphabetic OTP (A-Z).
   */
  generate6DigitOtp(): string {
    return this.generateAlphabeticOtp(DEFAULT_OTP_LENGTH);
  }

  /**
   * Generate an alphabetic OTP with custom length.
   */
  generateOtp(length: number = DEFAULT_OTP_LENGTH): string {
    return this.generateAlphabeticOtp(length);
  }

  /**
   * Generate an alphabetic OTP (uppercase letters only).
   * In non-production, a fixed code may be supplied via OTP_FIXED_CODE (6 letters).
   */
  generateAlphabeticOtp(length: number = DEFAULT_OTP_LENGTH): string {
    const env =
      this.configService.get<string>("app.node_env") || process.env.NODE_ENV;
    const fixed = this.configService.get<string>("OTP_FIXED_CODE");
    const isNonProd = (env || "development") !== "production";

    if (isNonProd) {
      if (fixed && new RegExp(`^[A-Za-z]{${length}}$`).test(fixed)) {
        return fixed.toUpperCase();
      }
      return "A".repeat(length);
    }

    let result = "";
    for (let i = 0; i < length; i++) {
      result += ALPHABETIC_OTP_CHARSET.charAt(
        randomInt(0, ALPHABETIC_OTP_CHARSET.length),
      );
    }
    return result;
  }

  /**
   * Generate OTP reference for tracking
   */
  generateOtpReference(
    email: string,
    type:
      | OtpType.EMAIL_VERIFICATION
      | OtpType.LOGIN
      | OtpType.PASSWORD_RESET
      | OtpType.INVITATION = OtpType.EMAIL_VERIFICATION,
  ): string {
    const timestamp = Date.now().toString(36);
    const random = randomInt(0, 0xffffff).toString(36).padStart(6, "0");

    this.logger.debug(`Generated OTP reference of type ${type}`, { type });
    return `otp_${type.toLowerCase()}_${timestamp}_${random}`;
  }

  /**
   * Generate alphanumeric OTP (letters + numbers)
   */
  generateAlphanumericOtp(length: number = DEFAULT_OTP_LENGTH): string {
    let result = "";
    for (let i = 0; i < length; i++) {
      result += ALPHANUMERIC_OTP_CHARSET.charAt(
        randomInt(0, ALPHANUMERIC_OTP_CHARSET.length),
      );
    }
    return result;
  }

  /**
   * Resolve the HMAC key.
   *
   * Throws rather than falling back to an unkeyed hash: a keyless digest is
   * brute-forceable from a dump, which is precisely the weakness this change
   * exists to remove. Boot-time validation (`validateConfiguration`) is the
   * first line of defence; this is the last.
   */
  private resolveKey(): Buffer {
    const configured =
      this.configService.get<string>("encryption_key") ||
      this.configService.get<string>("two_factor.encryption_key") ||
      process.env.ENCRYPTION_KEY;

    if (!configured) {
      throw new Error(
        "OtpUtil: ENCRYPTION_KEY is not set. OTP codes are protected with HMAC-SHA256 keyed by this value; without it every code in the database would be brute-forceable offline.",
      );
    }

    if (configured.length < MIN_ENCRYPTION_KEY_LENGTH) {
      throw new Error(
        `OtpUtil: ENCRYPTION_KEY must be at least ${MIN_ENCRYPTION_KEY_LENGTH} characters (got ${configured.length}). A short key degrades the HMAC to an unkeyed hash.`,
      );
    }

    return Buffer.from(configured, "utf8");
  }

  /**
   * Derive the stored value for a code.
   *
   * The `reference` is bound into the MAC input so a code verified against one
   * row cannot be replayed against another: without it, the same 6 digits would
   * produce the same digest for every user, so one cracked code would validate
   * everywhere.
   */
  private digest(code: string, reference: string): string {
    return createHmac(OTP_HMAC_ALGORITHM, this.resolveKey())
      .update(`${reference}:${code}`, "utf8")
      .digest("hex");
  }

  /**
   * Hash an OTP code before it is persisted to the database.
   * Returns a hex HMAC-SHA256 digest; the plaintext is never stored at rest.
   */
  hashOtp(code: string, reference: string): string {
    if (!code || !reference) {
      throw new Error(
        "OtpUtil: both code and reference are required to derive an OTP digest",
      );
    }

    return this.digest(code, reference);
  }

  /**
   * Verify a submitted OTP code against a stored digest.
   *
   * Comparison is constant-time. Values that are not a 64-char lowercase hex
   * digest fail closed, which is what makes pre-HMAC rows (Argon2 PHC strings)
   * reject cleanly instead of being compared — migration 078 expires those
   * outright, so they are dead rows rather than a supported format.
   */
  verifyOtp(code: string, reference: string, stored: string): boolean {
    if (!code || !reference || !stored) return false;
    if (!new RegExp(`^[0-9a-f]{${OTP_DIGEST_LENGTH}}$`).test(stored)) {
      return false;
    }

    const expected = Buffer.from(this.digest(code, reference), "hex");
    const actual = Buffer.from(stored, "hex");
    if (expected.length !== actual.length) return false;

    return timingSafeEqual(expected, actual);
  }
}
