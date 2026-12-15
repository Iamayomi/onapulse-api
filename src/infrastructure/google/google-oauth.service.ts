import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { OAuth2Client } from "google-auth-library";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { EnvironmentConfig } from "@/config";
import {
  GoogleIdTokenPayload,
  IGoogleOauthService,
} from "./interface/google-oauth.interface";

/**
 * GoogleOauthService
 * Verifies Google ID tokens server-side. Owns the OAuth2Client lifecycle and
 * the Google client id so use cases never touch the Google SDK directly.
 */
@Injectable()
export class GoogleOauthService implements IGoogleOauthService {
  private readonly logger = new StructuredLogger(GoogleOauthService.name);
  private readonly googleClient: OAuth2Client;
  private readonly googleClientId: string;

  constructor(
    private readonly configService: ConfigService<EnvironmentConfig>,
  ) {
    this.googleClientId =
      this.configService.get("google.client_id", { infer: true }) || "";
    this.googleClient = new OAuth2Client(this.googleClientId);
  }

  async verifyIdToken(idToken: string): Promise<GoogleIdTokenPayload | null> {
    try {
      const ticket = await this.googleClient.verifyIdToken({
        idToken,
        audience: this.googleClientId,
      });

      const payload = ticket.getPayload();
      if (!payload) {
        return null;
      }

      return {
        sub: payload.sub ?? "",
        email: payload.email ?? "",
        email_verified: payload.email_verified,
        given_name: payload.given_name,
        family_name: payload.family_name,
      };
    } catch (error) {
      this.logger.error("Google ID token verification failed", error);
      return null;
    }
  }
}
