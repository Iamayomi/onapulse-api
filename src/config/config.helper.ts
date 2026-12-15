import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  AppConfig,
  CacheConfig,
  DatabaseConfig,
  DevelopmentConfig,
  EnvironmentConfig,
  HealthConfig,
  JwtConfig,
  LoggingConfig,
  MonitoringConfig,
  OtpConfig,
  PerformanceConfig,
  SecurityConfig,
  SwaggerConfig,
} from "./config.types";

/**
 * Configuration Helper Service
 * Provides typed access to configuration values with utility methods
 */
@Injectable()
export class ConfigHelper {
  constructor(private configService: ConfigService<EnvironmentConfig, true>) {}
  /**
   * Get application configuration
   */
  get app(): AppConfig {
    return this.configService.get<AppConfig>("app");
  }

  /**
   * Get JWT configuration
   */
  get jwt(): JwtConfig {
    return this.configService.get<JwtConfig>("jwt");
  }

  /**
   * Get OTP configuration
   */
  get otp(): OtpConfig {
    return this.configService.get<OtpConfig>("otp");
  }

  /**
   * Get Database Configuration
   */
  get database(): DatabaseConfig {
    return this.configService.get<DatabaseConfig>("database");
  }

  /**
   * Get security configuration
   */
  get security(): SecurityConfig {
    return this.configService.get<SecurityConfig>("security");
  }

  /**
   * Get Swagger configuration
   */
  get swagger(): SwaggerConfig {
    return this.configService.get<SwaggerConfig>("swagger");
  }

  /**
   * Get logging configuration
   */
  get logging(): LoggingConfig {
    return this.configService.get<LoggingConfig>("logging");
  }

  /**
   * Get health check configuration
   */
  get health(): HealthConfig {
    return this.configService.get<HealthConfig>("health");
  }

  /**
   * Get performance configuration
   */
  get performance(): PerformanceConfig {
    return this.configService.get<PerformanceConfig>("performance");
  }

  /**
   * Get development configuration
   */
  get development(): DevelopmentConfig {
    return this.configService.get<DevelopmentConfig>("development");
  }

  /**
   * Get Cache configuration
   */
  get cache(): CacheConfig {
    return this.configService.get<CacheConfig>("cache");
  }

  /**
   * Get monitoring configuration (optional)
   */
  get monitoring(): MonitoringConfig | undefined {
    return this.configService.get<MonitoringConfig>("monitoring");
  }

  /**
   * Environment checks
   */
  get isDevelopment(): boolean {
    return this.app.node_env === "development";
  }

  get isProduction(): boolean {
    return this.app.node_env === "production";
  }

  get isStaging(): boolean {
    return this.app.node_env === "staging";
  }

  get isTest(): boolean {
    return this.app.node_env === "test";
  }

  /**
   * Feature flags
   */
  get isSwaggerEnabled(): boolean {
    return this.swagger.enabled && !this.isProduction;
  }

  get isHealthCheckEnabled(): boolean {
    return this.health.enabled;
  }

  get isRedisEnabled(): boolean {
    return Boolean(this.cache?.redis);
  }

  get isMonitoringEnabled(): boolean {
    return Boolean(this.monitoring?.metrics_enabled);
  }

  get isDebugMode(): boolean {
    return this.development.debug_mode;
  }

  get isRequestLoggingEnabled(): boolean {
    return this.development.request_logging;
  }

  /**
   * Get CORS origins
   */
  getCorsOrigins(): string[] {
    return this.security.middleware.cors_origin;
  }

  /**
   * Check if origin is allowed
   */
  isOriginAllowed(origin: string): boolean {
    return (
      this.security.middleware.cors_origin.includes(origin) ||
      this.security.middleware.cors_origin.includes("*")
    );
  }

  /**
   * Get JWT expiration in milliseconds
   */
  getJwtExpirationMs(): number {
    const expiresIn = this.jwt.expires_in;

    // Parse time strings like '24h', '30m', '7d'
    const match = expiresIn.match(/^(\d+)([smhd])$/);
    if (!match) {
      throw new Error(`Invalid JWT expiration format: ${expiresIn}`);
    }

    const [, value, unit] = match;
    const numValue = parseInt(value, 10);

    switch (unit) {
      case "s":
        return numValue * 1000;
      case "m":
        return numValue * 60 * 1000;
      case "h":
        return numValue * 60 * 60 * 1000;
      case "d":
        return numValue * 24 * 60 * 60 * 1000;
      default:
        throw new Error(`Invalid JWT expiration unit: ${unit}`);
    }
  }

  /**
   * Get rate limit configuration for throttler
   */
  getThrottlerConfig(): Array<{ name: string; ttl: number; limit: number }> {
    return [
      {
        name: "global",
        ttl: this.security.rate_limit.ttl,
        limit: this.security.rate_limit.limit,
      },
      {
        name: "per-user",
        ttl: 3600000, // 1 hour
        limit: this.security.rate_limit.per_user,
      },
    ];
  }

  /**
   * Get log level hierarchy
   */
  getLogLevels(): string[] {
    const level = this.logging.level.toLowerCase();
    const levels = ["error", "warn", "log", "debug", "verbose"];
    const currentIndex = levels.indexOf(level);
    return currentIndex >= 0 ? levels.slice(0, currentIndex + 1) : ["error"];
  }

  /**
   * Should log at level
   */
  shouldLogLevel(level: string): boolean {
    return this.getLogLevels().includes(level.toLowerCase());
  }

  /**
   * Get Swagger base URL
   */
  getSwaggerUrl(): string {
    return `http://localhost:${this.app.port}/${this.swagger.path}`;
  }

  /**
   * Get health check URL
   */
  getHealthCheckUrl(): string {
    return `http://localhost:${this.app.port}/api/v1/health`;
  }

  /**
   * Get application info for startup logging
   */
  getStartupInfo(): {
    name: string;
    version: string;
    environment: string;
    port: number;
    urls: {
      api: string;
      health: string;
      swagger?: string;
    };
  } {
    return {
      name: this.app.app_name,
      version: this.app.app_version,
      environment: this.app.node_env,
      port: this.app.port,
      urls: {
        api: `http://localhost:${this.app.port}/api/v1`,
        health: this.getHealthCheckUrl(),
        ...(this.isSwaggerEnabled && { swagger: this.getSwaggerUrl() }),
      },
    };
  }

  /**
   * Validate environment-specific requirements
   */
  validateEnvironment(): void {
    if (this.isProduction) {
      // Production-specific validations
      if (this.jwt.secret === "default-secret-change-in-production") {
        throw new Error("JWT_SECRET must be changed in production");
      }

      if (this.development.debug_mode) {
        throw new Error("Debug mode should be disabled in production");
      }

      if (this.swagger.enabled) {
        Logger.warn("Swagger is enabled in production - consider disabling");
      }
    }

    if (this.isDevelopment) {
      // Development-specific validations
      if (!this.development.debug_mode) {
        Logger.warn("Debug mode is disabled in development");
      }
    }
  }

  /**
   * Get environment summary for logging
   */
  getEnvironmentSummary(): Record<string, unknown> {
    return {
      app: `${this.app.app_name} v${this.app.app_version}`,
      environment: this.app.node_env,
      port: this.app.port,
      features: {
        swagger: this.isSwaggerEnabled,
        healthCheck: this.isHealthCheckEnabled,
        redis: this.isRedisEnabled,
        monitoring: this.isMonitoringEnabled,
        debug: this.isDebugMode,
      },
      security: {
        helmet: this.security.middleware.helmet_enabled,
        compression: this.security.middleware.compression_enabled,
        corsOrigins: this.security.middleware.cors_origin.length,
      },
    };
  }
}
