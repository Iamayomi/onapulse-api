import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createPublicKey, JsonWebKey } from "node:crypto";
import jwt, { JwtHeader } from "jsonwebtoken";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { EnvironmentConfig } from "@/config";
import {
  AppleIdTokenPayload,
  IAppleOauthService,
} from "./interface/apple-oauth.interface";

interface AppleJwk extends JsonWebKey {
  kid?: string;
}

interface AppleKeysResponse {
  keys: AppleJwk[];
}

interface AppleTokenPayload {
  sub: string;
  email?: string;
  email_verified?: boolean | string;
  is_private_email?: boolean | string;
  iss?: string;
  aud?: string | string[];
  exp?: number;
}

/**
 * AppleOauthService
 * Verifies Apple identity tokens (Sign in with Apple) server-side.
 *
 * Fetches Apple's JWKS, selects the matching key by `kid`, and verifies the JWT
 * signature/claims (issuer + audience). No Apple client secret is required for
 * token verification (only for the authorization-code exchange flow).
 */
@Injectable()
export class AppleOauthService implements IAppleOauthService {
  private readonly logger = new StructuredLogger(AppleOauthService.name);
  private readonly appleClientIds: string[];
  private cachedKeys: { keys: AppleJwk[]; fetchedAt: number } | null = null;
  private readonly keysTtlMs = 60 * 60 * 1000; // 1 hour

  constructor(
    private readonly configService: ConfigService<EnvironmentConfig>,
  ) {
    const raw =
      this.configService.get("apple.client_id", { infer: true }) || "";
    this.appleClientIds = raw
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
  }

  isConfigured(): boolean {
    return this.appleClientIds.length > 0;
  }

  async verifyIdToken(idToken: string): Promise<AppleIdTokenPayload | null> {
    if (!this.isConfigured()) {
      this.logger.warn("Apple OAuth is not configured");
      return null;
    }

    try {
      const header = this.decodeHeader(idToken);
      if (!header?.kid) return null;

      const jwk = await this.getMatchingKey(header.kid);
      if (!jwk) return null;

      const publicKey = createPublicKey({ key: jwk, format: "jwk" });
      const pem = publicKey.export({ type: "spki", format: "pem" }).toString();

      const audience: [string, ...string[]] = [this.appleClientIds[0], ...this.appleClientIds.slice(1)];
      const payload = jwt.verify(idToken, pem, {
        algorithms: ["RS256"],
        issuer: "https://appleid.apple.com",
        audience,
      }) as AppleTokenPayload;

      if (!payload?.sub) return null;

      return {
        sub: payload.sub,
        email: payload.email,
        email_verified: this.normalizeBoolean(payload.email_verified),
        is_private_email: this.normalizeBoolean(payload.is_private_email),
      };
    } catch (error) {
      this.logger.error("Apple ID token verification failed", error);
      return null;
    }
  }

  private decodeHeader(token: string): JwtHeader | null {
    try {
      const decoded = jwt.decode(token, { complete: true });
      if (!decoded || typeof decoded === "string") return null;
      return decoded.header;
    } catch {
      return null;
    }
  }

  private async getMatchingKey(kid: string): Promise<AppleJwk | null> {
    const keys = await this.getKeys();
    const match = keys.find((k) => k.kid === kid);
    if (match) return match;

    // Key rotation: refresh once if kid not found.
    this.cachedKeys = null;
    const refreshed = await this.getKeys();
    return refreshed.find((k) => k.kid === kid) ?? null;
  }

  private async getKeys(): Promise<AppleJwk[]> {
    const now = Date.now();
    if (
      this.cachedKeys &&
      now - this.cachedKeys.fetchedAt < this.keysTtlMs &&
      this.cachedKeys.keys.length > 0
    ) {
      return this.cachedKeys.keys;
    }

    const res = await fetch("https://appleid.apple.com/auth/keys", {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch Apple keys: ${res.status}`);
    }

    const data = (await res.json()) as AppleKeysResponse;
    const keys = Array.isArray(data.keys) ? data.keys : [];
    this.cachedKeys = { keys, fetchedAt: now };
    return keys;
  }

  private normalizeBoolean(value: boolean | string | undefined): boolean {
    if (typeof value === "boolean") return value;
    if (typeof value === "string") return value.toLowerCase() === "true";
    return false;
  }
}
