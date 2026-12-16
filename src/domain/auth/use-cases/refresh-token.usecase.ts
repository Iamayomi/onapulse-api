import { Injectable } from "@nestjs/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { JwtGenerationService } from "@/infrastructure/auth/jwt/jwt-generation.service";
import { JwtValidationService } from "@/infrastructure/auth/jwt/jwt-validation.service";
import { SessionService } from "@/infrastructure/auth/session/session.service";
import { RedisCacheService } from "@/infrastructure/cache/redis-cache.service";
import { canUserLogin, isAccountVerified, UserStatus } from "@/common";
import {
  ResponseBuilder,
  createUnauthenticatedError,
  createNotFoundError,
} from "@/common/responses";
import { IApiResponse } from "@/common/interface/response.interface";
import { RefreshTokenDto } from "@/presentation/auth/dto/refresh-token.dto";
import { RefreshTokenData } from "../interface/auth.interface";

/**
 * RefreshTokenUseCase
 * Issues new access token using a valid refresh token
 * Validates refresh token, blacklists old one, generates new token pair, and updates session
 */
@Injectable()
export class RefreshTokenUseCase {
  private readonly logger = new StructuredLogger(RefreshTokenUseCase.name);

  constructor(
    private readonly userRepo: UserRepository,
    private readonly jwtService: JwtGenerationService,
    private readonly jwtValidation: JwtValidationService,
    private readonly sessionService: SessionService,
    private readonly redis: RedisCacheService,
  ) {}

  async execute(
    data: RefreshTokenDto,
  ): Promise<IApiResponse<RefreshTokenData>> {
    this.logger.entry('Executing RefreshTokenUseCase', { hasRefreshToken: !!data.refresh_token });
    try {
      const payload = await this.jwtValidation.validateToken(
        data.refresh_token,
      );

      if (payload.token_type !== "refresh") {
        return ResponseBuilder.error(
          createUnauthenticatedError("Invalid token type"),
        );
      }

      // Blacklist the old refresh token
      if (payload.jti) {
        await this.redis.blacklistToken(
          payload.jti,
          new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        );
      }

      const user = await this.userRepo.findByIdDomain(payload.sub);
      if (!user) {
        return ResponseBuilder.error(
          createNotFoundError("User", "id", "User not found"),
        );
      }

      if (!canUserLogin(user.status)) {
        return ResponseBuilder.error(
          createUnauthenticatedError(
            user.status === UserStatus.PENDING_VERIFICATION
              ? "Please verify your email address before signing in."
              : `Account is ${user.status}. Access denied.`,
          ),
        );
      }

      if (!isAccountVerified(user)) {
        return ResponseBuilder.error(
          createUnauthenticatedError(
            "Please verify your email address before signing in.",
          ),
        );
      }

      // Preserve the original refresh token lifetime so sessions are not
      // shortened on refresh.
      const remainingSeconds = Math.max(
        0,
        Math.floor((payload.exp ?? 0) - Date.now() / 1000),
      );
      const refreshExpiresIn =
        remainingSeconds > 0 ? `${remainingSeconds}s` : undefined;

      const tokens = await this.jwtService.generateTokens(
        {
          id: user.id,
          email: user.email,
          roles: user.roles,
        },
        refreshExpiresIn,
      );

      // A refresh token with no live session means the session was revoked
      // (logout, "revoke all sessions", password reset, etc.).
      const session = await this.sessionService.getSessionByJti(payload.jti);
      if (!session) {
        return ResponseBuilder.error(
          createUnauthenticatedError(
            "Session has been revoked. Please sign in again.",
          ),
        );
      }

      // Bind the newly issued tokens to the session so they can be revoked.
      await this.sessionService.mapTokenToSession(
        session.session_id,
        tokens.access_jti,
        tokens.expires_in,
      );
      await this.sessionService.mapTokenToSession(
        session.session_id,
        tokens.refresh_jti,
        remainingSeconds > 0 ? remainingSeconds : tokens.expires_in,
      );

      this.logger.info("Token refreshed successfully", { userId: user.id });

      return ResponseBuilder.success(
        {
          tokens: {
            access_token: tokens.access_token,
            refresh_token: tokens.refresh_token,
            expires_in: tokens.expires_in,
            token_type: tokens.token_type,
          },
        },
        "Token refreshed successfully",
      );
    } catch (error) {
      this.logger.error("Token refresh failed", error);
      return ResponseBuilder.internalError("Token refresh failed");
    }
  }
}
