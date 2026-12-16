/**
 * Configuration Type Definitions
 * Centralized type definitions for the Onapulse API service configuration
 */

/**
 * Application Configuration
 */
export interface AppConfig {
  port: number;
  node_env: string;
  app_name: string;
  app_version: string;
  frontend_url: string;
}

/**
 * JWT Configuration
 */
export interface JwtConfig {
  secret: string;
  expires_in: string;
  refresh_expires_in: string;
}

/**
 * Database Configuration
 */
export interface DatabaseConfig {
  uri: string;
  max_pool_size: number;
  min_pool_size: number;
  connect_timeout_ms: number;
  idle_timeout_ms: number;
  ssl?: boolean;
  ssl_reject_unauthorized?: boolean;
  synchronize?: boolean;
}

/**
 * Security Configuration
 */
export interface SecurityConfig {
  middleware: {
    cors_origin: string[];
    helmet_enabled: boolean;
    compression_enabled: boolean;
  };
  rate_limit: {
    ttl: number;
    limit: number;
    per_user: number;
  };
  session: {
    secret: string;
    max_age: number;
    secure: boolean;
    http_only: boolean;
  };
  lockout: {
    max_attempts: number;
    lockout_duration: number;
    reset_after: number;
  };
}
/**
 * Swagger Configuration
 */
export interface SwaggerConfig {
  enabled: boolean;
  title: string;
  description: string;
  version: string;
  path: string;
}

/**
 * Logging Configuration
 */
export interface LoggingConfig {
  level: string;
  format: string;
  file_enabled: boolean;
  file_path: string;
}

/**
 * Health Check Configuration
 */
export interface HealthConfig {
  enabled: boolean;
  timeout: number;
}

/**
 * Cache Configuration
 */
export interface CacheConfig {
  redis: {
    uri: string;
    password?: string;
    db: number;
    connect_timeout: number;
    lazy_connect: boolean;
    max_retries_per_request: number;
    retry_delay_on_failover: number;
  };
  ttl: {
    session: number;
    otp: number;
    user_cache: number;
    /**
     * Lifetime of the cached `users.credential_version` used by the request-path
     * revocation check. Deliberately short: this value gates whether a
     * pre-credential-change token is accepted, so the worst-case exposure from a
     * stale entry is this window. See `JwtValidationService`.
     */
    credential_version: number;
  };
}

/**
 * Performance Configuration
 */
export interface PerformanceConfig {
  request_timeout: number;
  max_request_size: string;
  compression_threshold: number;
}

/**
 * Development Configuration
 */
export interface DevelopmentConfig {
  debug_mode: boolean;
  pretty_print_logs: boolean;
  request_logging: boolean;
  response_logging: boolean;
}

/**
 * Cloudinary Configuration
 */
export interface CloudinaryConfig {
  cloud_name: string;
  api_key: string;
  api_secret: string;
}

/**
 * ClickHouse Configuration
 */
export interface ClickHouseConfig {
  enabled: boolean;
  url: string;
  host: string;
  port: number;
  username: string;
  password: string;
  database: string;
  request_timeout_ms: number;
  backfill: {
    enabled: boolean;
    interval_ms: number;
    startup_delay_ms: number;
    batch_limit: number;
    source_scan_limit: number;
  };
}

export interface SyncMaintenanceConfig {
  dead_letter_replay: {
    enabled: boolean;
    interval_ms: number;
    startup_delay_ms: number;
    batch_limit: number;
    source_scan_limit: number;
  };
}

/**
 * OTP Configuration
 */
export interface OtpConfig {
  length: number;
  expires_in: number;
  max_attempts: number;
  cooldown_period: number;
  algorithms: {
    email: string;
    sms: string;
  };
}

/**
 * Monitoring Configuration (Future)
 */
export interface MonitoringConfig {
  metrics_enabled: boolean;
  prometheus_port?: number;
  jaeger_endpoint?: string;
}

/**
 * Seeding Configuration
 */
export interface SeedingConfig {
  auto_seed: boolean;
  force_reseed: boolean;
}

/**
 * Google OAuth Configuration
 */
export interface GoogleConfig {
  client_id: string;
}

/**
 * GitHub OAuth Configuration
 */
export interface GitHubConfig {
  client_id: string;
  client_secret: string;
}

/**
 * Apple Sign In Configuration
 */
export interface AppleConfig {
  /** Comma-separated list of accepted audiences (Service ID / Bundle ID). */
  client_id: string;
}

/**
 * Resend Email Configuration
 */
export interface ResendConfig {
  api_key: string;
  from_email: string;
  from_name: string;
}


/**
 * Complete Environment Configuration Interface
 */
export interface EnvironmentConfig {
  app: AppConfig;
  jwt: JwtConfig;
  otp: OtpConfig;
  cloudinary: CloudinaryConfig;
  database: DatabaseConfig;
  security: SecurityConfig;
  swagger: SwaggerConfig;
  logging: LoggingConfig;
  health: HealthConfig;
  performance: PerformanceConfig;
  development: DevelopmentConfig;
  cache: CacheConfig;
  monitoring?: MonitoringConfig;
  seeding: SeedingConfig;
  google: GoogleConfig;
  github: GitHubConfig;
  apple: AppleConfig;
  resend: ResendConfig;
  clickhouse: ClickHouseConfig;
  sync_maintenance: SyncMaintenanceConfig;
}

/**
 * Configuration Validation Schema
 */
export interface ConfigValidationSchema {
  NODE_ENV: "development" | "staging" | "production" | "test";
  PORT: number;
  JWT_SECRET: string;
}
