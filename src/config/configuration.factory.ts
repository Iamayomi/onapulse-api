import {
  AppConfig,
  AppleConfig,
  CacheConfig,
  ClickHouseConfig,
  CloudinaryConfig,
  DatabaseConfig,
  DevelopmentConfig,
  EnvironmentConfig,
  GitHubConfig,
  GoogleConfig,
  HealthConfig,
  JwtConfig,
  LoggingConfig,
  MonitoringConfig,
  OtpConfig,
  PerformanceConfig,
  SecurityConfig,
  SeedingConfig,
  SwaggerConfig,
  ResendConfig,
} from "./config.types";

/**
 * Configuration Factory
 * Creates configuration object from environment variables with proper defaults
 */
export const configurationFactory = (): EnvironmentConfig => {
  // Helper to strip wrapping quotes from env values
  const stripQuotes = (value: string | undefined): string | undefined => {
    if (!value) return value;
    const trimmed = value.trim();
    // Remove one leading and one trailing quote/backtick if present
    return trimmed.replace(/^["'`]/, "").replace(/["'`]$/, "");
  };
  // Helper function to parse boolean
  const parseBoolean = (
    value: string | undefined,
    defaultValue: boolean = false,
  ): boolean => {
    if (!value) return defaultValue;
    return value.toLowerCase() === "true";
  };

  // Helper function to parse number
  const parseNumber = (
    value: string | undefined,
    defaultValue: number,
  ): number => {
    if (!value) return defaultValue;
    const unquoted = stripQuotes(value);
    if (!unquoted) return defaultValue;
    const parsed = parseInt(unquoted, 10);
    return isNaN(parsed) ? defaultValue : parsed;
  };

  // Helper function to parse array
  const parseArray = (
    value: string | undefined,
    defaultValue: string[] = [],
  ): string[] => {
    if (!value) return defaultValue;
    return value
      .split(",")
      .map(item => stripQuotes(item)?.trim() || "")
      .filter(Boolean);
  };

  // Application Configuration
  const app: AppConfig = {
    port: parseNumber(process.env.PORT, 3000),
    node_env: process.env.NODE_ENV || "development",
    app_name: process.env.APP_NAME || "onapulse-api",
    app_version: process.env.APP_VERSION || "1.0.0",
    frontend_url: process.env.FRONTEND_URL || "http://localhost:3000",
  };

  // JWT Configuration — secret is required, no default fallback
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET environment variable is required");
  }
  const jwt: JwtConfig = {
    secret: process.env.JWT_SECRET,
    expires_in: process.env.JWT_EXPIRES_IN || "24h",
    refresh_expires_in: process.env.JWT_REFRESH_EXPIRES_IN || "7d",
  };

  // Database Configuration
  const database: DatabaseConfig = {
    uri:
      process.env.DATABASE_URL ||
      "postgresql://postgres:postgres@localhost:5432/onapulse",
    max_pool_size: parseNumber(process.env.DB_MAX_POOL_SIZE, 10),
    min_pool_size: parseNumber(process.env.DB_MIN_POOL_SIZE, 5),
    connect_timeout_ms: parseNumber(process.env.DB_CONNECT_TIMEOUT_MS, 10000),
    idle_timeout_ms: parseNumber(process.env.DB_IDLE_TIMEOUT_MS, 30000),
    ssl: process.env.DB_SSL === "true" || process.env.DB_SSL === "1",
    ssl_reject_unauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== "false",
    synchronize:
      process.env.DB_SYNCHRONIZE === "true" ||
      process.env.DB_SYNCHRONIZE === "1",
  };

  // Cloudinary Configuration
  const cloudinary: CloudinaryConfig = {
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME || "your-cloud-name",
    api_key: process.env.CLOUDINARY_API_KEY || "your-api-key",
    api_secret: process.env.CLOUDINARY_API_SECRET || "your-api-secret",
  };

  // Security Configuration
  const security: SecurityConfig = {
    middleware: {
      // Both clients are browsers during local development, so both origins have
      // to be listed or the preflight fails with no
      // These local origins are convenient for browser clients during development.
      cors_origin: parseArray(process.env.CORS_ORIGIN, [
        "http://localhost:3000",
        "http://localhost:3001",
        "http://localhost:8081",
      ]),
      helmet_enabled: parseBoolean(process.env.HELMET_ENABLED, true),
      compression_enabled: parseBoolean(process.env.COMPRESSION_ENABLED, true),
    },
    rate_limit: {
      ttl: parseNumber(process.env.RATE_LIMIT_TTL, 60000), // 1 minute
      limit: parseNumber(process.env.RATE_LIMIT_LIMIT, 10), // 10 requests per minute
      per_user: parseNumber(process.env.RATE_LIMIT_PER_USER, 100), // 100 requests per user per hour
    },
    session: {
      secret:
        process.env.SESSION_SECRET ||
        "your-session-secret-key-change-in-production",
      max_age: parseNumber(process.env.SESSION_MAX_AGE, 24 * 60 * 60 * 1000), // 24 hours
      secure: parseBoolean(
        process.env.SESSION_SECURE,
        process.env.NODE_ENV === "production",
      ),
      http_only: true,
    },
    lockout: {
      max_attempts: parseNumber(process.env.MAX_LOGIN_ATTEMPTS, 5),
      lockout_duration: parseNumber(
        process.env.ACCOUNT_LOCKOUT_DURATION,
        15 * 60 * 1000,
      ), // 15 minutes
      reset_after: parseNumber(
        process.env.LOCKOUT_RESET_AFTER,
        24 * 60 * 60 * 1000,
      ), // 24 hours
    },

  };

  // OTP Configuration
  const otp: OtpConfig = {
    length: parseNumber(process.env.OTP_LENGTH, 6),
    expires_in: parseNumber(process.env.OTP_EXPIRES_IN, 5 * 60 * 1000), // 5 minutes
    max_attempts: parseNumber(process.env.MAX_OTP_ATTEMPTS, 3),
    cooldown_period: parseNumber(process.env.OTP_COOLDOWN_PERIOD, 60 * 1000), // 1 minute
    algorithms: {
      email: process.env.OTP_EMAIL_ALGORITHM || "numeric",
      sms: process.env.OTP_SMS_ALGORITHM || "numeric",
    },
  };


  // Swagger Configuration — disabled by default in production
  const swagger: SwaggerConfig = {
    enabled: parseBoolean(
      process.env.SWAGGER_ENABLED,
      app.node_env !== "production",
    ),
    title: process.env.SWAGGER_TITLE || "Onapulse API",
    description:
      process.env.SWAGGER_DESCRIPTION || "Onapulse financial data and analytics API",
    version: process.env.SWAGGER_VERSION || "1.0.0",
    path: process.env.SWAGGER_PATH || "api-docs",
  };

  // Logging Configuration
  const logging: LoggingConfig = {
    level: process.env.LOG_LEVEL || "debug",
    format: process.env.LOG_FORMAT || "json",
    file_enabled: parseBoolean(process.env.LOG_FILE_ENABLED, false),
    file_path: process.env.LOG_FILE_PATH || "logs/onapulse-api.log",
  };

  // Health Check Configuration
  const health: HealthConfig = {
    enabled: parseBoolean(process.env.HEALTH_CHECK_ENABLED, true),
    timeout: parseNumber(process.env.HEALTH_CHECK_TIMEOUT, 5000),
  };

  // Performance Configuration
  const performance: PerformanceConfig = {
    request_timeout: parseNumber(process.env.REQUEST_TIMEOUT, 30000),
    max_request_size: process.env.MAX_REQUEST_SIZE || "10mb",
    compression_threshold: parseNumber(process.env.COMPRESSION_THRESHOLD, 1024),
  };

  // Development Configuration
  const development: DevelopmentConfig = {
    debug_mode: parseBoolean(
      process.env.DEBUG_MODE,
      app.node_env === "development",
    ),
    pretty_print_logs: parseBoolean(
      process.env.PRETTY_PRINT_LOGS,
      app.node_env === "development",
    ),
    request_logging: parseBoolean(
      process.env.REQUEST_LOGGING,
      app.node_env === "development",
    ),
    response_logging: parseBoolean(process.env.RESPONSE_LOGGING, false),
  };

  // Cache Configuration
  const cache: CacheConfig = {
    redis: {
      uri:
        process.env.REDIS_URL ||
        process.env.REDIS_URI ||
        "redis://localhost:6379",
      password: process.env.REDIS_PASSWORD,
      db: parseNumber(process.env.REDIS_DB, 0),
      connect_timeout: parseNumber(process.env.REDIS_CONNECT_TIMEOUT, 10000),
      lazy_connect: true,
      max_retries_per_request: parseNumber(process.env.REDIS_MAX_RETRIES, 3),
      retry_delay_on_failover: parseNumber(process.env.REDIS_RETRY_DELAY, 100),
    },
    ttl: {
      session: parseNumber(process.env.CACHE_SESSION_TTL, 24 * 60 * 60), // 24 hours in seconds
      otp: parseNumber(process.env.CACHE_OTP_TTL, 5 * 60), // 5 minutes in seconds
      user_cache: parseNumber(process.env.CACHE_USER_TTL, 30 * 60), // 30 minutes in seconds
      // Short by design. This cache fronts the credential-version check that
      // makes session revocation atomic with a credential write, so a stale
      // entry is exactly the window in which a revoked token still works.
      // 60s instead of the 24h session TTL.
      credential_version: parseNumber(
        process.env.CACHE_CREDENTIAL_VERSION_TTL,
        60,
      ),
    },
  };

  // Seeding Configuration
  const seeding: SeedingConfig = {
    auto_seed: parseBoolean(process.env.AUTO_SEED, false),
    force_reseed: parseBoolean(process.env.FORCE_RESEED, false),
  };

  // Google OAuth Configuration
  const google: GoogleConfig = {
    client_id: process.env.GOOGLE_CLIENT_ID || "",
  };

  // GitHub OAuth Configuration
  const github: GitHubConfig = {
    client_id: process.env.GITHUB_CLIENT_ID || "",
    client_secret: process.env.GITHUB_CLIENT_SECRET || "",
  };

  // Apple Sign In Configuration (comma-separated Service ID / Bundle IDs)
  const apple: AppleConfig = {
    client_id: process.env.APPLE_CLIENT_ID || "",
  };

  // Monitoring Configuration (optional)
  const monitoring: MonitoringConfig | undefined = parseBoolean(
    process.env.METRICS_ENABLED,
  )
    ? {
        metrics_enabled: true,
        prometheus_port: parseNumber(process.env.PROMETHEUS_PORT, 9090),
        jaeger_endpoint: process.env.JAEGER_ENDPOINT,
      }
    : undefined;


  // Resend Email Configuration
  const resend: ResendConfig = {
    api_key: process.env.RESEND_API_KEY || "",
    from_email: process.env.RESEND_FROM_EMAIL || "noreply@onapulse.app",
    from_name: process.env.RESEND_FROM_NAME || "Onapulse",
  };

  // ClickHouse Analytics Configuration
  const clickhouse: ClickHouseConfig = {
    enabled: parseBoolean(
      process.env.CLICKHOUSE_ENABLED,
      !!(process.env.CLICKHOUSE_URL || process.env.CLICKHOUSE_HOST),
    ),
    url: process.env.CLICKHOUSE_URL || "",
    host: process.env.CLICKHOUSE_HOST || "localhost",
    port: parseNumber(process.env.CLICKHOUSE_PORT, 8123),
    username: process.env.CLICKHOUSE_USER || "default",
    password: process.env.CLICKHOUSE_PASSWORD || "",
    database: process.env.CLICKHOUSE_DATABASE || "onapulse",
    request_timeout_ms: parseNumber(process.env.CLICKHOUSE_REQUEST_TIMEOUT_MS, 10000),
    backfill: {
      enabled: parseBoolean(process.env.CLICKHOUSE_BACKFILL_WORKER_ENABLED, false),
      interval_ms: parseNumber(process.env.CLICKHOUSE_BACKFILL_INTERVAL_MS, 60000),
      startup_delay_ms: parseNumber(process.env.CLICKHOUSE_BACKFILL_STARTUP_DELAY_MS, 5000),
      batch_limit: parseNumber(process.env.CLICKHOUSE_BACKFILL_BATCH_LIMIT, 500),
      source_scan_limit: parseNumber(process.env.CLICKHOUSE_BACKFILL_SOURCE_SCAN_LIMIT, 100),
    },
  };

  const sync_maintenance = {
    dead_letter_replay: {
      enabled: parseBoolean(process.env.SYNC_DEAD_LETTER_REPLAY_WORKER_ENABLED, false),
      interval_ms: parseNumber(process.env.SYNC_DEAD_LETTER_REPLAY_INTERVAL_MS, 60000),
      startup_delay_ms: parseNumber(process.env.SYNC_DEAD_LETTER_REPLAY_STARTUP_DELAY_MS, 15000),
      batch_limit: parseNumber(process.env.SYNC_DEAD_LETTER_REPLAY_BATCH_LIMIT, 100),
      source_scan_limit: parseNumber(process.env.SYNC_DEAD_LETTER_REPLAY_SOURCE_SCAN_LIMIT, 100),
    },
  };

  const config: EnvironmentConfig = {
    app,
    jwt,
    otp,
    database,
    cloudinary,
    security,
    swagger,
    logging,
    health,
    performance,
    development,
    cache,
    monitoring,
    seeding,
    google,
    github,
    apple,
    resend,
    clickhouse,
    sync_maintenance,
  };

  // Validate here rather than through ConfigModule's `validate` option: Nest
  // passes that hook the raw flat env (dotenv + process.env), not this typed
  // object, so it cannot be used to check nested config. `validateConfiguration`
  // used to be exported and never called at all, which is why a missing
  // ENCRYPTION_KEY only surfaced the first time an OTP was issued. Throwing here
  // fails boot instead, which is the point of validating configuration.
  validateConfiguration(config);

  return config;
};

/**
 * Validate Configuration
 * Validates required configuration values
 */
export const validateConfiguration = (config: EnvironmentConfig): void => {
  const errors: string[] = [];

  // Validate required app settings
  if (!config.app.port || config.app.port < 1 || config.app.port > 65535) {
    errors.push("Invalid PORT: must be a number between 1 and 65535");
  }

  if (!config.database.uri) {
    errors.push("Database URI is required");
  }

  if (!config.cloudinary.cloud_name) {
    errors.push("Cloudinary name is required");
  }

  if (!config.cloudinary.api_secret) {
    errors.push("Cloudinary api secret key is required");
  }

  if (!config.cloudinary.api_key) {
    errors.push("Cloudinary api key is required");
  }

  if (
    !["development", "staging", "production", "test"].includes(
      config.app.node_env,
    )
  ) {
    errors.push(
      "Invalid NODE_ENV: must be development, staging, production, or test",
    );
  }

  // Validate JWT settings
  if (!config.jwt.secret) {
    errors.push("JWT_SECRET is required");
  }

  if (config.jwt.secret.length < 32) {
    errors.push("JWT_SECRET must be at least 32 characters long");
  }

  // Validate security settings
  // NOTE: this used to read `!config.security.lockout.max_attempts < 1`, which
  // parses as `(!x) < 1` — always false, so the check never fired. It went
  // unnoticed because validateConfiguration was exported but never invoked.
  if (config.security.lockout.max_attempts < 1) {
    errors.push("Max login attempts must be at least 1");
  }

  // Validate OTP settings
  if (config.otp.length < 4 || config.otp.length > 8) {
    errors.push("OTP length must be between 4 and 8 digits");
  }

  if (config.otp.expires_in < 60000) {
    // 1 minute minimum
    errors.push("OTP expiration must be at least 1 minute");
  }

  // Validate rate limiting
  if (config.security.rate_limit.ttl < 1000) {
    errors.push("RATE_LIMIT_TTL must be at least 1000ms (1 second)");
  }

  if (config.security.rate_limit.limit < 1) {
    errors.push("RATE_LIMIT_LIMIT must be at least 1");
  }

  // Validate health check timeout
  if (config.health.timeout < 1000) {
    errors.push("HEALTH_CHECK_TIMEOUT must be at least 1000ms (1 second)");
  }

  // Validate Cache/Redis configuration
  if (config.cache.redis.db < 0 || config.cache.redis.db > 15) {
    errors.push("REDIS_DB must be between 0 and 15");
  }

  if (config.cache.redis.connect_timeout < 1000) {
    errors.push("REDIS_CONNECT_TIMEOUT must be at least 1000ms");
  }

  // Production-specific validations
  if (config.app.node_env === "production") {
    if (
      config.security.session.secret ===
      "your-session-secret-key-change-in-production"
    ) {
      errors.push("Default session secret detected in production");
    }

    if (!config.security.session.secure) {
      errors.push("Session cookies should be secure in production");
    }

    if (!config.resend.api_key) {
      errors.push("RESEND_API_KEY must be set in production");
    }

    if (!config.resend.from_email) {
      errors.push("RESEND_FROM_EMAIL must be set in production");
    }
  }

  // Validate cache TTL values
  const ttlConfigs = config.cache.ttl;
  Object.entries(ttlConfigs).forEach(([key, value]) => {
    if (value < 1) {
      errors.push(`Cache TTL ${key} must be at least 1 second`);
    }
    if (value > 86400) {
      // 24 hours
      errors.push(
        `Cache TTL ${key} should not exceed 86400 seconds (24 hours)`,
      );
    }
  });


  // Throw validation errors
  if (errors.length > 0) {
    throw new Error(`Configuration validation failed:\n${errors.join("\n")}`);
  }
};

/**
 * Get Configuration Summary
 * Returns a summary of the current configuration (safe for logging)
 */
export const getConfigurationSummary = (
  config: EnvironmentConfig,
): Record<string, unknown> => ({
  app: {
    name: config.app.app_name,
    version: config.app.app_version,
    environment: config.app.node_env,
    port: config.app.port,
  },
  database: {
    connected: !!config.database.uri,
    pool_size: `${config.database.min_pool_size}-${config.database.max_pool_size}`,
  },
  swagger: {
    swagger: config.swagger.enabled,
  },

  resend: {
    from_email: config.resend.from_email,
    from_name: config.resend.from_name,
  },
  cloudinary: {
    cloud_name: config.cloudinary.cloud_name,
  },

  otp: {
    length: config.otp.length,
    expires_in_minutes: Math.floor(config.otp.expires_in / 60000),
    max_attempts: config.otp.max_attempts,
  },
  cache: {
    enabled: !!config.cache.redis.uri,
    session_ttl_hours: Math.floor(config.cache.ttl.session / 3600),
  },
  security: {
    corsOrigins: config.security.middleware.cors_origin.length,
    compression: config.security.middleware.compression_enabled,
    helmet: config.security.middleware.helmet_enabled,
    jwt_expires_in: config.jwt.expires_in,
    refresh_expires_in: config.jwt.refresh_expires_in,
    rate_limit_enabled: true,
    max_login_attempts: config.security.lockout.max_attempts,
  },
  monitoring: {
    metrics_enabled: config.monitoring?.metrics_enabled ?? false,
    jaeger_endpoint: config.monitoring?.jaeger_endpoint,
    healthChecks: config.health.enabled,
  },
  performance: {
    requestTimeout: config.performance.request_timeout,
    maxRequestSize: config.performance.max_request_size,
    compression_threshold: config.performance.compression_threshold,
  },
});
