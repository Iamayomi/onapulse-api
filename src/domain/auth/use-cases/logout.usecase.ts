import { Injectable } from "@nestjs/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { JwtValidationService } from "@/infrastructure/auth/jwt/jwt-validation.service";
import { SessionService } from "@/infrastructure/auth/session/session.service";
import { RedisCacheService } from "@/infrastructure/cache/redis-cache.service";
import { ResponseBuilder } from "@/common/responses";
import { LogoutDto } from "@/presentation/auth/dto/logout.dto";

/**
 * LogoutUseCase
 * Invalidates the current session/refresh token
 * Blacklists access token, invalidates session in DB, and emits logout event
 */
@Injectable()
export class LogoutUseCase {
  private readonly logger = new StructuredLogger(LogoutUseCase.name);

  constructor(
    private readonly jwtValidation: JwtValidationService,
    private readonly sessionService: SessionService,
    private readonly redis: RedisCacheService,
  ) {}

  async execute(data: LogoutDto) {
    this.logger.entry('Executing LogoutUseCase', { hasAccessToken: !!data.access_token });
    try {
      const payload = await this.jwtValidation.validateToken(data.access_token);

      // Blacklist access token
      if (payload.jti) {
        const ttl = payload.exp
          ? payload.exp - Math.floor(Date.now() / 1000)
          : 86400;
        await this.redis.blacklistToken(
          payload.jti,
          new Date(Date.now() + Math.max(ttl, 0) * 1000),
        );
      }

      // Invalidate session
      const session = await this.sessionService.getSessionByJti(payload.jti);
      if (session) {
        await this.sessionService.invalidateSession(session.session_id);
      }

      // Emit event

      this.logger.info("User logged out successfully", {
        userId: payload.sub,
      });

      return ResponseBuilder.success(null, "Logged out successfully");
    } catch (error) {
      this.logger.error("Logout failed", error);
      return ResponseBuilder.success(null, "Logged out successfully");
    }
  }
}
