import { StructuredLogger } from "@/common/logging/structured-logger";
import { Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as jwt from "jsonwebtoken";
import { JwtPayload } from "../interface/jwt-payload.interface";
import { RedisCacheService } from "../../cache/redis-cache.service";
import { EnvironmentConfig } from "@/config";
import { TokenUtils } from "@/common/utils/token.utils";

/**
 * JWT Validation Service - Auth Service
 * Validates JWT tokens received
 * Following Google Cloud IAM patterns for zero-trust architecture
 */
@Injectable()
export class JwtValidationService {
  private readonly logger = new StructuredLogger(JwtValidationService.name);
  private readonly secretKey: string;

  constructor(
    private readonly configService: ConfigService<EnvironmentConfig>,
    private readonly redis: RedisCacheService,
  ) {
    // Unified config keys (typed)
    const jwtCfg = this.configService.get("jwt", { infer: true });
    if (!jwtCfg?.secret) {
      throw new Error("jwt.secret is required but not configured");
    }
    this.secretKey = jwtCfg.secret;
  }

  /**
   * Validate JWT token from gRPC metadata
   * Implements Google Cloud zero-trust validation
   */
  async validateToken(token: string): Promise<JwtPayload> {
    try {
      // Remove 'Bearer ' prefix if present
      const cleanToken = token.replace(/^Bearer\s+/i, "");

      // Verify token with Google Cloud standard options
      const decoded = jwt.verify(cleanToken, this.secretKey, {
        algorithms: ["HS256"], // Google recommends HS256 for service-to-service
        clockTolerance: 30, // 30 second clock skew tolerance
      }) as JwtPayload;

      // Enforce token revocation via Redis blacklist (by jti)
      const jti = typeof decoded.jti === "string" ? decoded.jti : undefined;
      if (!jti) {
        throw new UnauthorizedException("Token missing required jti claim");
      }

      const blacklisted = await this.redis.isTokenBlacklisted(jti);
      if (blacklisted) {
        throw new UnauthorizedException("Token has been revoked");
      }

      this.logger.debug("JWT token validated successfully in auth service", {
        sub: decoded.sub,
        iss: decoded.iss,
        aud: decoded.aud,
        exp: decoded.exp,
      });

      return decoded;
    } catch (error) {
      this.logger.error("JWT token validation failed in auth service", {
        error: error instanceof Error ? error.message : "Unknown error",
        tokenPrefix: TokenUtils.sanitizeTokenForLogging(token),
      });

      if (error instanceof jwt.TokenExpiredError) {
        throw new UnauthorizedException("Token has expired");
      }

      if (error instanceof jwt.JsonWebTokenError) {
        throw new UnauthorizedException("Invalid token signature");
      }

      if (error instanceof jwt.NotBeforeError) {
        throw new UnauthorizedException("Token not yet valid");
      }

      throw new UnauthorizedException("Token validation failed");
    }
  }

  /**
   * Extract user context from validated JWT token
   * Returns user information for use cases
   */
  extractUserContext(payload: JwtPayload): {
    userId: string;
    email?: string;
    scope?: string[];
  } {
    return {
      userId: payload.sub,
      email: payload.email,
      scope: payload.scope || [],
    };
  }

  /**
   * Extract token from authorization metadata
   */
  extractTokenFromMetadata(metadata: {
    get(key: string): string[];
  }): string | undefined {
    const authHeader = metadata.get("authorization")?.[0];

    if (!authHeader) {
      return undefined;
    }

    // Handle both "Bearer token" and raw token formats
    if (authHeader.startsWith("Bearer ")) {
      return authHeader;
    }

    return `Bearer ${authHeader}`;
  }

  /**
   * Extract token payload without verification (for debugging)
   */
  decodeToken(token: string): JwtPayload | null {
    try {
      const cleanToken = token.replace(/^Bearer\s+/i, "");
      return jwt.decode(cleanToken) as JwtPayload;
    } catch (error) {
      this.logger.warn("Failed to decode token", {
        error: error instanceof Error ? error.message : "Unknown error",
      });
      return null;
    }
  }
}
