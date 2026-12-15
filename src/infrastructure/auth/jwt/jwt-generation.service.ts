import { StructuredLogger } from "@/common/logging/structured-logger";
import { Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { ConfigService } from "@nestjs/config";
import { EnvironmentConfig } from "@/config";
import { v4 as uuidv4 } from "uuid";
import { JwtPayload } from "../interface/jwt-payload.interface";

/**
 * JWT Token Generation Service
 * Generates access and refresh tokens following Google Cloud IAM patterns
 */
@Injectable()
export class JwtGenerationService {
  private readonly logger = new StructuredLogger(JwtGenerationService.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService<EnvironmentConfig>,
  ) {}

  /**
   * Generate access and refresh tokens for authenticated user
   */
  async generateTokens(
    user: {
      id: string;
      email: string;
      roles: string[];
    },
    refreshExpiresIn?: string,
  ): Promise<{
    access_token: string;
    refresh_token: string;
    expires_in: number;
    token_type: string;
    access_jti: string;
    refresh_jti: string;
  }> {
    const now = Math.floor(Date.now() / 1000);
    const jwtCfg = this.configService.get("jwt", { infer: true });
    const accessExpiresIn = jwtCfg?.expires_in || "24h";
    const refreshExpiry =
      refreshExpiresIn || jwtCfg?.refresh_expires_in || "7d";

    // Access token payload - Google Cloud standard claims
    const accessPayload: JwtPayload = {
      sub: user.id, // Subject (User ID)
      email: user.email,
      roles: user.roles,
      iat: now, // Issued at
      jti: uuidv4(), // Token ID for blacklist and traceability
    };

    // Refresh token payload - minimal claims for security
    const refreshPayload: JwtPayload = {
      sub: user.id,
      email: user.email,
      roles: user.roles,
      iat: now,
      token_type: "refresh",
      jti: uuidv4(),
    };

    try {
      const [accessToken, refreshToken] = await Promise.all([
        this.jwtService.signAsync(accessPayload, {
          expiresIn: accessExpiresIn as any,
        }),
        this.jwtService.signAsync(refreshPayload, {
          expiresIn: refreshExpiry as any,
        }),
      ]);

      // Calculate expires_in seconds for access token
      const expiresInSeconds = this.parseExpirationToSeconds(accessExpiresIn);

      this.logger.debug("JWT tokens generated successfully", {
        userId: user.id,
        email: user.email,
        accessExpiresIn,
        refreshExpiry,
      });

      return {
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_in: expiresInSeconds,
        token_type: "Bearer",
        access_jti: accessPayload.jti,
        refresh_jti: refreshPayload.jti,
      };
    } catch (error) {
      this.logger.error("Failed to generate JWT tokens", {
        error: error instanceof Error ? error.message : "Unknown error",
        userId: user.id,
        email: user.email,
      });
      throw new Error("Token generation failed");
    }
  }

  /**
   * Parse expiration string to seconds
   */
  private parseExpirationToSeconds(expiration: string): number {
    const match = expiration.match(/^(\d+)([smhd])$/);
    if (!match) {
      // Default to 24 hours if parsing fails
      return 86400;
    }

    const [, value, unit] = match;
    const num = parseInt(value, 10);

    switch (unit) {
      case "s":
        return num;
      case "m":
        return num * 60;
      case "h":
        return num * 3600;
      case "d":
        return num * 86400;
      default:
        return 86400;
    }
  }

  /**
   * Verify and refresh tokens
   */
  async refreshTokens(refreshToken: string): Promise<{
    access_token: string;
    refresh_token: string;
    expires_in: number;
    token_type: string;
  }> {
    try {
      // Verify refresh token
      const payload = await this.jwtService.verifyAsync(refreshToken);

      if (payload.token_type !== "refresh") {
        throw new Error("Invalid refresh token type");
      }

      // TODO: Get user from database using payload.sub
      // For now, we'll need the user object to generate new tokens
      throw new Error(
        "Refresh token functionality requires user lookup - implement after user repository integration",
      );
    } catch (error) {
      this.logger.error("Failed to refresh tokens", {
        error: error instanceof Error ? error.message : "Unknown error",
      });
      throw new Error("Token refresh failed");
    }
  }
}
