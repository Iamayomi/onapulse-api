import { StructuredLogger } from "@/common/logging/structured-logger";
import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { randomUUID, createHash } from "crypto";
import { EnvironmentConfig } from "@/config";
import { RedisCacheService } from "../../cache/redis-cache.service";
import {
  SessionData,
  CreateSessionRequest,
} from "../interface/session.interface";

export {
  SessionData,
  CreateSessionRequest,
} from "../interface/session.interface";

/**
 * Session Management Service
 * Handles user sessions with device tracking and security features
 */
@Injectable()
export class SessionService {
  private readonly logger = new StructuredLogger(SessionService.name);
  private readonly sessionTtlSeconds: number;

  constructor(
    private readonly configService: ConfigService<EnvironmentConfig>,
    private readonly redis: RedisCacheService,
  ) {
    // Default 7 days session TTL (seconds) from typed cache ttl
    const ttl = this.configService.get("cache.ttl", { infer: true });
    this.sessionTtlSeconds = ttl?.session || 7 * 24 * 60 * 60;
  }

  /**
   * Create new user session
   */
  async createSession(request: CreateSessionRequest): Promise<SessionData> {
    const now = new Date();
    const ttlSeconds = request.ttl_seconds || this.sessionTtlSeconds;
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

    const sessionId = this.generateSessionId();

    const session: SessionData = {
      session_id: sessionId,
      user_id: request.user_id,
      device_info: request.device_info,
      ip_address: request.ip_address,
      device_id: request.device_id,
      device_name: request.device_name,
      created_at: now.toISOString(),
      last_accessed_at: now.toISOString(),
      expires_at: expiresAt.toISOString(),
      is_active: true,
      refresh_token_hash: request.refresh_token
        ? this.hashToken(request.refresh_token)
        : undefined,
    };

    // Persist session in Redis with TTL
    try {
      await this.redis.setSession(
        sessionId,
        {
          session_id: session.session_id,
          user_id: session.user_id,
          device_info: session.device_info,
          ip_address: session.ip_address,
          device_id: session.device_id,
          device_name: session.device_name,
          created_at: new Date(session.created_at),
          expires_at: new Date(session.expires_at),
          is_active: session.is_active,
        },
        ttlSeconds,
      );

      // Track the access and refresh token JTIs so the whole session can be
      // revoked (access + refresh) when the user logs out or revokes it.
      if (request.access_jti) {
        await this.redis.mapJtiToSession(
          request.access_jti,
          sessionId,
          ttlSeconds,
        );
      }
      if (request.refresh_jti) {
        await this.redis.mapJtiToSession(
          request.refresh_jti,
          sessionId,
          ttlSeconds,
        );
      }
    } catch (e) {
      this.logger.warn("Failed to persist session in Redis", e);
    }

    this.logger.debug("Session created successfully", {
      session_id: sessionId,
      user_id: request.user_id,
      device_info: request.device_info,
      expires_at: session.expires_at,
    });

    return session;
  }

  /**
   * Map an access token JTI to a session for quick lookups and revocation
   */
  async mapTokenToSession(
    sessionId: string,
    jti: string,
    accessTtlSeconds: number,
  ): Promise<void> {
    await this.redis.mapJtiToSession(jti, sessionId, accessTtlSeconds);
  }

  /**
   * Find JTI by session (if mapped during login)
   */
  async getJtisBySession(sessionId: string): Promise<string[]> {
    return this.redis.getJtisBySessionId(sessionId);
  }

  /**
   * Resolve a session by access token JTI
   */
  async getSessionByJti(jti: string): Promise<SessionData | null> {
    const sessionId = await this.redis.getSessionIdByJti(jti);
    if (!sessionId) return null;
    return this.validateSession(sessionId);
  }

  /**
   * Update session last accessed time
   */
  updateSessionAccess(sessionId: string): void {
    const now = new Date();
    // Currently we don’t store last_accessed in Redis session value; could emit an event if needed

    this.logger.debug("Session access updated", {
      session_id: sessionId,
      last_accessed_at: now.toISOString(),
    });
  }

  /**
   * Invalidate user session
   */
  async invalidateSession(sessionId: string): Promise<void> {
    // Revoke the JWTs bound to this session before deleting it so in-flight
    // access tokens are rejected immediately and refresh tokens can't be used.
    const jtis = await this.redis.getJtisBySessionId(sessionId);
    for (const jti of jtis) {
      const ttl = await this.redis.getJtiTtlSeconds(jti);
      if (ttl && ttl > 0) {
        await this.redis.blacklistToken(jti, new Date(Date.now() + ttl * 1000));
      }
    }

    await this.redis.deleteSession(sessionId);

    this.logger.debug("Session invalidated", {
      session_id: sessionId,
      revoked_tokens: jtis.length,
    });
  }

  /**
   * Invalidate all user sessions (useful for security events)
   */
  async invalidateAllUserSessions(userId: string): Promise<void> {
    const sessions = await this.getUserSessions(userId);
    for (const session of sessions) {
      await this.invalidateSession(session.session_id);
    }
    // Clear any stale references the active-session lookup didn't cover
    await this.redis.deleteUserSessions(userId);

    this.logger.info("All user sessions invalidated", {
      user_id: userId,
      count: sessions.length,
    });
  }

  /**
   * Get active user sessions
   */
  async getUserSessions(userId: string): Promise<SessionData[]> {
    try {
      const cached = await this.redis.listUserSessions(userId);
      const now = new Date();

      // Map to service SessionData shape (ISO strings) and filter active/non-expired
      const sessions: SessionData[] = cached
        .map(s => ({
          session_id: s.session_id,
          user_id: s.user_id,
          device_info: s.device_info || "",
          ip_address: s.ip_address || "",
          device_id: s.device_id,
          device_name: s.device_name,
          created_at: new Date(s.created_at).toISOString(),
          last_accessed_at: new Date(s.created_at).toISOString(),
          expires_at: new Date(s.expires_at).toISOString(),
          is_active: s.is_active,
        }))
        .filter(s => s.is_active && new Date(s.expires_at) > now);

      return sessions;
    } catch (e) {
      this.logger.error("Failed to get user sessions", {
        user_id: userId,
        error:
          e instanceof Error
            ? e.message
            : typeof e === "string"
              ? e
              : (JSON.stringify(e) ?? "Unknown error"),
      });
      return [];
    }
  }

  /**
   * Check if a device has been used before for this user.
   * Prefers a stable client device_id; falls back to device_info (UA) for
   * older clients that don't send a device id.
   */
  async isKnownDevice(
    userId: string,
    deviceInfo: string,
    deviceId?: string,
  ): Promise<boolean> {
    const sessions = await this.getUserSessions(userId);
    if (deviceId) {
      return sessions.some(s => s.device_id === deviceId);
    }
    return sessions.some(s => s.device_info === deviceInfo);
  }

  /**
   * Check whether this IP has been seen before for this user (coarse "new
   * location/network" signal). Only meaningful when an IP is known.
   */
  async isKnownIp(userId: string, ipAddress: string): Promise<boolean> {
    if (!ipAddress || ipAddress === "unknown") return true;
    const sessions = await this.getUserSessions(userId);
    if (sessions.length === 0) return false;
    return sessions.some(s => s.ip_address === ipAddress);
  }

  /**
   * Validate session
   */
  async validateSession(sessionId: string): Promise<SessionData | null> {
    const cached = await this.redis.getSession(sessionId);
    if (!cached) return null;

    const now = new Date();
    if (new Date(cached.expires_at) < now || !cached.is_active) {
      await this.invalidateSession(sessionId);
      return null;
    }

    // Convert to service SessionData (ISO strings)
    const session: SessionData = {
      session_id: cached.session_id,
      user_id: cached.user_id,
      device_info: cached.device_info || "",
      ip_address: cached.ip_address || "",
      device_id: cached.device_id,
      device_name: cached.device_name,
      created_at: new Date(cached.created_at).toISOString(),
      last_accessed_at: now.toISOString(),
      expires_at: new Date(cached.expires_at).toISOString(),
      is_active: cached.is_active,
    };

    this.updateSessionAccess(sessionId);
    return session;
  }

  /**
   * Generate unique session ID using crypto.randomUUID
   */
  private generateSessionId(): string {
    return `sess_${randomUUID()}`;
  }

  /**
   * Hash token for secure storage using SHA-256
   */
  private hashToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }

  /**
   * Clean up expired sessions (should be run periodically)
   */
  // cleanupExpiredSessions(): void {
  //   // TODO: Implement cleanup job
  //   // const now = new Date();
  //   // await this.sessionRepository.deleteExpiredSessions(now.toISOString());

  //   this.logger.debug("Expired sessions cleanup completed");
  // }
}
