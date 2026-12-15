import { StructuredLogger } from "@/common/logging/structured-logger";
import {
  isTransientRedisError,
  redisErrorCode,
} from "@/common/utils/redis-error.util";
import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import Redis from "ioredis";
import { EnvironmentConfig } from "../../config/config.types";
import {
  SessionData,
  OTPData,
  RateLimitResult,
} from "./interface/cache.interface";

@Injectable()
export class RedisCacheService implements OnModuleDestroy {
  private readonly logger = new StructuredLogger(RedisCacheService.name);
  private readonly redis: Redis;

  constructor(
    private readonly configService: ConfigService<EnvironmentConfig>,
  ) {
    const cacheConfig = this.configService.get("cache.redis", { infer: true });
    const uri = cacheConfig.uri || "redis://localhost:6379";

    this.logger.info("Connecting to Redis", {
      url: uri.replace(/\/\/.*@/, "//***@"),
    });

    // Create Redis instance using configuration
    const isTls = uri.startsWith("rediss://");
    const tlsOptions = isTls
      ? {
          tls: {
            servername: new URL(uri).hostname,
          },
        }
      : {};

    this.redis = new Redis(uri, {
      password: cacheConfig.password,
      db: cacheConfig.db,
      connectTimeout: cacheConfig.connect_timeout,
      lazyConnect: cacheConfig.lazy_connect,
      maxRetriesPerRequest: cacheConfig.max_retries_per_request,
      retryStrategy: (times: number) => {
        const delay = Math.min(times * 1000, 5000);
        this.logger.debug("Redis connection retry scheduled", {
          attempt: times,
          retry_in_ms: delay,
        });
        return delay;
      },
      ...tlsOptions,
    });

    this.redis.on("connect", () => {
      this.logger.info("Redis connected", {
        url: uri.replace(/\/\/.*@/, "//***@"),
      });
    });

    this.redis.on("ready", () => {
      this.logger.info("Redis ready", { db: cacheConfig.db || 0 });
    });

    this.redis.on("error", error => {
      const err = error instanceof Error ? error : new Error(String(error));
      if (isTransientRedisError(err)) {
        // Expected while ioredis is retrying an unreachable upstream; the
        // eventual "Redis connected"/"Redis ready" lines are the signal that
        // everything is fine. Only surfaced again if retries exhaust.
        this.logger.debug("Redis connection transient error (retrying)", {
          code: redisErrorCode(err),
          message: err.message,
        });
        return;
      }
      this.logger.error("Redis connection error", err);
    });

    this.redis.on("reconnecting", (delay: number) => {
      this.logger.debug("Redis reconnecting", { delay_ms: delay });
    });

    this.redis.on("close", () => {
      this.logger.warn("Redis connection closed");
    });
  }

  onModuleDestroy() {
    this.redis.disconnect();
    this.logger.info("Redis disconnected");
  }

  // =====================================
  // SESSION MANAGEMENT
  // =====================================

  async setSession(
    sessionId: string,
    sessionData: SessionData,
    ttlSeconds?: number,
  ): Promise<void> {
    try {
      const key = `session:${sessionId}`;
      const defaultTtl =
        this.configService.get("cache.ttl.session", { infer: true }) || 86400;
      const ttl = ttlSeconds || defaultTtl;

      await this.redis.setex(key, ttl, JSON.stringify(sessionData));

      // Track session ID in user's session set
      const userSessionsKey = `user_sessions:${sessionData.user_id}`;
      await this.redis.sadd(userSessionsKey, sessionId);
      await this.redis.expire(userSessionsKey, ttl);

      this.logger.debug(`Session cached: ${sessionId}`);
    } catch (error) {
      this.logger.error(`Failed to cache session ${sessionId}:`, error);
      throw error;
    }
  }

  async getSession(sessionId: string): Promise<SessionData | null> {
    try {
      const key = `session:${sessionId}`;
      const data = await this.redis.get(key);

      if (!data) {
        this.logger.debug(`Session not found: ${sessionId}`);
        return null;
      }

      this.logger.debug(`Session retrieved: ${sessionId}`);
      return JSON.parse(data);
    } catch (error) {
      this.logger.error(`Failed to retrieve session ${sessionId}:`, error);
      return null;
    }
  }

  async deleteSession(sessionId: string): Promise<boolean> {
    try {
      // Get session data first to know the userId for set cleanup
      const sessionData = await this.getSession(sessionId);
      const key = `session:${sessionId}`;
      const result = await this.redis.del(key);

      // Remove from user's session set
      if (sessionData?.user_id) {
        await this.redis.srem(
          `user_sessions:${sessionData.user_id}`,
          sessionId,
        );
      }

      // Clean up JTI mappings for this session
      const jtis = await this.getJtisBySessionId(sessionId);
      if (jtis.length > 0) {
        await this.redis.del(...jtis.map(jti => `jti:${jti}`));
      }
      await this.redis.del(`session_jtis:${sessionId}`);

      this.logger.debug(`Session deleted: ${sessionId}`);
      return result > 0;
    } catch (error) {
      this.logger.error(`Failed to delete session ${sessionId}:`, error);
      return false;
    }
  }

  async deleteUserSessions(userId: string): Promise<number> {
    try {
      const userSessionsKey = `user_sessions:${userId}`;
      const sessionIds = await this.redis.smembers(userSessionsKey);

      let deletedCount = 0;
      for (const sessionId of sessionIds) {
        const result = await this.redis.del(`session:${sessionId}`);
        if (result > 0) deletedCount++;
      }

      // Clear the user's session set
      await this.redis.del(userSessionsKey);

      this.logger.info(`Deleted ${deletedCount} sessions for user: ${userId}`);
      return deletedCount;
    } catch (error) {
      this.logger.error(`Failed to delete sessions for user ${userId}:`, error);
      return 0;
    }
  }

  // =====================================
  // JWT TOKEN BLACKLISTING
  // =====================================

  async blacklistToken(tokenId: string, expiresAt: Date): Promise<void> {
    try {
      const key = `blacklist:${tokenId}`;
      const ttl = Math.max(
        Math.floor((expiresAt.getTime() - Date.now()) / 1000),
        0,
      );

      if (ttl > 0) {
        await this.redis.setex(key, ttl, "blacklisted");
        this.logger.debug(`Token blacklisted: ${tokenId}`);
      }
    } catch (error) {
      this.logger.error(`Failed to blacklist token ${tokenId}:`, error);
      throw error;
    }
  }

  async isTokenBlacklisted(tokenId: string): Promise<boolean> {
    const key = `blacklist:${tokenId}`;
    const result = await this.redis.exists(key);

    const isBlacklisted = result === 1;
    this.logger.debug(`Token ${tokenId} blacklisted: ${isBlacklisted}`);
    return isBlacklisted;
  }

  // =====================================
  // LIST USER SESSIONS
  // =====================================
  async listUserSessions(userId: string): Promise<SessionData[]> {
    try {
      const userSessionsKey = `user_sessions:${userId}`;
      const sessionIds = await this.redis.smembers(userSessionsKey);
      const sessions: SessionData[] = [];

      for (const sessionId of sessionIds) {
        const data = await this.redis.get(`session:${sessionId}`);
        if (!data) {
          // Clean up stale reference
          await this.redis.srem(userSessionsKey, sessionId);
          continue;
        }
        const session: SessionData = JSON.parse(data);
        sessions.push(session);
      }

      return sessions;
    } catch (error) {
      this.logger.error(`Failed to list sessions for user ${userId}:`, error);
      return [];
    }
  }

  // =====================================
  // TOKEN ↔ SESSION MAPPING (JTI)
  // =====================================

  async mapJtiToSession(
    jti: string,
    sessionId: string,
    ttlSeconds: number,
  ): Promise<void> {
    try {
      await this.redis.setex(`jti:${jti}`, ttlSeconds, sessionId);
      const setKey = `session_jtis:${sessionId}`;
      await this.redis.sadd(setKey, jti);
      await this.redis.expire(setKey, ttlSeconds);
      this.logger.debug(`Mapped jti to session: ${jti} -> ${sessionId}`);
    } catch (error) {
      this.logger.error("Failed to map jti to session", {
        jti,
        sessionId,
        error,
      });
    }
  }

  async getSessionIdByJti(jti: string): Promise<string | null> {
    try {
      const val = await this.redis.get(`jti:${jti}`);
      return val || null;
    } catch (error) {
      this.logger.error("Failed to get session by jti", { jti, error });
      return null;
    }
  }

  async getJtisBySessionId(sessionId: string): Promise<string[]> {
    try {
      const values = await this.redis.smembers(`session_jtis:${sessionId}`);
      return values || [];
    } catch (error) {
      this.logger.error("Failed to get jtis by session", {
        sessionId,
        error,
      });
      return [];
    }
  }

  async getJtiTtlSeconds(jti: string): Promise<number | null> {
    try {
      const ttl = await this.redis.ttl(`jti:${jti}`);
      if (ttl && ttl > 0) return ttl;
      return null;
    } catch (error) {
      this.logger.error("Failed to get TTL for jti", { jti, error });
      return null;
    }
  }

  // =====================================
  // OTP MANAGEMENT
  // =====================================

  async setOTP(
    otpReference: string,
    otpData: OTPData,
    ttlSeconds?: number,
  ): Promise<void> {
    try {
      const key = `otp:${otpReference}`;
      const defaultTtl =
        this.configService.get("cache.ttl.otp", { infer: true }) || 300;
      const ttl = ttlSeconds || defaultTtl;

      await this.redis.setex(key, ttl, JSON.stringify(otpData));
      this.logger.debug(`OTP cached: ${otpReference}`);
    } catch (error) {
      this.logger.error(`Failed to cache OTP ${otpReference}:`, error);
      throw error;
    }
  }

  async getOTP(otpReference: string): Promise<OTPData | null> {
    try {
      const key = `otp:${otpReference}`;
      const data = await this.redis.get(key);

      if (!data) {
        this.logger.debug(`OTP not found: ${otpReference}`);
        return null;
      }

      this.logger.debug(`OTP retrieved: ${otpReference}`);
      return JSON.parse(data);
    } catch (error) {
      this.logger.error(`Failed to retrieve OTP ${otpReference}:`, error);
      return null;
    }
  }

  async deleteOTP(otpReference: string): Promise<boolean> {
    try {
      const key = `otp:${otpReference}`;
      const result = await this.redis.del(key);

      this.logger.debug(`OTP deleted: ${otpReference}`);
      return result > 0;
    } catch (error) {
      this.logger.error(`Failed to delete OTP ${otpReference}:`, error);
      return false;
    }
  }

  async incrementOTPAttempts(otpReference: string): Promise<number> {
    try {
      const otpData = await this.getOTP(otpReference);
      if (!otpData) {
        return 0;
      }

      otpData.attempts += 1;

      // Calculate remaining TTL
      const ttl = await this.redis.ttl(`otp:${otpReference}`);
      await this.setOTP(otpReference, otpData, ttl > 0 ? ttl : 300);

      this.logger.debug(
        `OTP attempts incremented: ${otpReference} (${otpData.attempts})`,
      );
      return otpData.attempts;
    } catch (error) {
      this.logger.error(
        `Failed to increment OTP attempts ${otpReference}:`,
        error,
      );
      return 0;
    }
  }

  // =====================================
  // RATE LIMITING
  // =====================================

  async incrementRateLimit(
    key: string,
    windowSeconds: number,
    maxAttempts: number,
  ): Promise<RateLimitResult> {
    try {
      const rateLimitKey = `rate:${key}`;

      // Use sliding window with current timestamp
      const now = Date.now();
      const windowStart = now - windowSeconds * 1000;

      // Remove old entries and add current request
      await this.redis
        .multi()
        .zremrangebyscore(rateLimitKey, "-inf", windowStart)
        .zadd(rateLimitKey, now, now)
        .expire(rateLimitKey, windowSeconds)
        .exec();

      // Count requests in current window
      const count = await this.redis.zcard(rateLimitKey);
      const remaining = Math.max(0, maxAttempts - count);
      const blocked = count > maxAttempts;
      const reset_time = new Date(now + windowSeconds * 1000);

      this.logger.debug(
        `⏱️ Rate limit ${key}: ${count}/${maxAttempts}, blocked: ${blocked}`,
      );

      return { count, remaining, reset_time, blocked };
    } catch (error) {
      this.logger.error(`Failed to check rate limit ${key}:`, error);
      // Return permissive values on error
      return {
        count: 0,
        remaining: maxAttempts,
        reset_time: new Date(),
        blocked: false,
      };
    }
  }

  async resetRateLimit(key: string): Promise<void> {
    try {
      const rateLimitKey = `rate:${key}`;
      await this.redis.del(rateLimitKey);

      this.logger.debug(`Rate limit reset: ${key}`);
    } catch (error) {
      this.logger.error(`Failed to reset rate limit ${key}:`, error);
    }
  }

  // =====================================
  // GENERAL CACHE OPERATIONS
  // =====================================

  /**
   * Ping Redis and return the round-trip latency in milliseconds.
   * Throws if the connection is not healthy.
   */
  async ping(): Promise<number> {
    const startedAt = Date.now();
    await this.redis.ping();
    return Date.now() - startedAt;
  }

  async set(key: string, value: any, ttlSeconds?: number): Promise<void> {
    try {
      const stringValue =
        typeof value === "string" ? value : JSON.stringify(value);

      if (ttlSeconds) {
        await this.redis.setex(key, ttlSeconds, stringValue);
      } else {
        await this.redis.set(key, stringValue);
      }

      this.logger.debug(`Cache set: ${key}`);
    } catch (error) {
      this.logger.error(`Failed to set cache ${key}:`, error);
      throw error;
    }
  }

  async get<T = any>(key: string): Promise<T | null> {
    try {
      const value = await this.redis.get(key);

      if (!value) {
        this.logger.debug(`Cache miss: ${key}`);
        return null;
      }

      this.logger.debug(`Cache hit: ${key}`);

      try {
        return JSON.parse(value);
      } catch {
        return value as T;
      }
    } catch (error) {
      this.logger.error(`Failed to get cache ${key}:`, error);
      return null;
    }
  }

  async del(key: string): Promise<boolean> {
    try {
      const result = await this.redis.del(key);
      this.logger.debug(`Cache deleted: ${key}`);
      return result > 0;
    } catch (error) {
      this.logger.error(`Failed to delete cache ${key}:`, error);
      return false;
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      const result = await this.redis.exists(key);
      return result === 1;
    } catch (error) {
      this.logger.error(`Failed to check cache exists ${key}:`, error);
      return false;
    }
  }

  /**
   * Atomically increment a counter with auto-expiry.
   * Uses INCR + EXPIRE in a pipeline to avoid TTL loss on crash.
   * Returns the count AFTER increment (1-based).
   */
  async incrementWithExpire(key: string, ttlSeconds: number): Promise<number> {
    try {
      const results = await this.redis
        .multi()
        .incr(key)
        .expire(key, ttlSeconds)
        .exec();

      // results is [[null, value], [null, 1]] — first element is the INCR result
      const count = (results?.[0]?.[1] as number) ?? 0;
      return count;
    } catch (error) {
      this.logger.error(
        `Failed to increment with expire for key ${key}:`,
        error,
      );
      throw error;
    }
  }

  /**
   * Get current value of a counter key (returns 0 if missing).
   */
  async getCounter(key: string): Promise<number> {
    try {
      const val = await this.redis.get(key);
      return val ? parseInt(val, 10) : 0;
    } catch (error) {
      this.logger.error(`Failed to get counter for key ${key}:`, error);
      return 0;
    }
  }

  // =====================================
  // SET OPERATIONS (for multi-value keys)
  // =====================================

  async sadd(key: string, ...members: string[]): Promise<number> {
    try {
      return await this.redis.sadd(key, ...members);
    } catch (error) {
      this.logger.error(`Failed to sadd ${key}:`, error);
      throw error;
    }
  }

  async srem(key: string, ...members: string[]): Promise<number> {
    try {
      return await this.redis.srem(key, ...members);
    } catch (error) {
      this.logger.error(`Failed to srem ${key}:`, error);
      throw error;
    }
  }

  async smembers(key: string): Promise<string[]> {
    try {
      return await this.redis.smembers(key);
    } catch (error) {
      this.logger.error(`Failed to smembers ${key}:`, error);
      return [];
    }
  }

  async scard(key: string): Promise<number> {
    try {
      return await this.redis.scard(key);
    } catch (error) {
      this.logger.error(`Failed to scard ${key}:`, error);
      return 0;
    }
  }

  async expire(key: string, seconds: number): Promise<boolean> {
    try {
      const result = await this.redis.expire(key, seconds);
      return result === 1;
    } catch (error) {
      this.logger.error(`Failed to expire ${key}:`, error);
      return false;
    }
  }

  pipeline() {
    return this.redis.pipeline();
  }

  async flushAll(): Promise<void> {
    try {
      await this.redis.flushall();
      this.logger.warn("All cache data flushed");
    } catch (error) {
      this.logger.error("Failed to flush cache:", error);
      throw error;
    }
  }
}
