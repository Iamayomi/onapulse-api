/**
 * HTTP Related Constants
 */
 
/**
 * Custom HTTP Headers
 */
export const HTTP_HEADERS = {
  CORRELATION_ID: "X-Correlation-ID",
  REQUEST_ID: "X-Request-ID",
  RESPONSE_TIME: "X-Response-Time",
  API_VERSION: "X-API-Version",
  SERVICE_NAME: "X-Service-Name",
  USER_ID: "X-User-ID",
  USER_ROLE: "X-User-Role",
  TRACE_ID: "X-Trace-ID",
  SPAN_ID: "X-Span-ID",
  CLIENT_IP: "X-Client-IP",
  FORWARDED_FOR: "X-Forwarded-For",
  USER_AGENT: "User-Agent",
  AUTHORIZATION: "Authorization",
  API_KEY: "X-API-Key",
} as const;

/**
 * Request/Response Constants
 */
export const REQUEST_CONSTANTS = {
  DEFAULT_PAGE_SIZE: 10,
  MAX_PAGE_SIZE: 100,
  MIN_PAGE_SIZE: 1,
  DEFAULT_PAGE: 1,
  MAX_SEARCH_LENGTH: 500,
  DEFAULT_TIMEOUT: 30000, // 30 seconds
  MAX_TIMEOUT: 300000, // 5 minutes
  MAX_REQUEST_SIZE: "10mb",
  DEFAULT_SORT_ORDER: "desc",
} as const;

/**
 * Rate Limiting Constants
 */
export const RATE_LIMIT_CONSTANTS = {
  DEFAULT_WINDOW_MS: 60000, // 1 minute
  DEFAULT_MAX_REQUESTS: 100,
  STRICT_WINDOW_MS: 15000, // 15 seconds
  STRICT_MAX_REQUESTS: 20,
  BURST_WINDOW_MS: 1000, // 1 second
  BURST_MAX_REQUESTS: 10,
  PER_USER_WINDOW_MS: 3600000, // 1 hour
  PER_USER_MAX_REQUESTS: 1000,
} as const;

/**
 * Cache Constants
 */
export const CACHE_CONSTANTS = {
  DEFAULT_TTL: 300, // 5 minutes
  SHORT_TTL: 60, // 1 minute
  MEDIUM_TTL: 900, // 15 minutes
  LONG_TTL: 3600, // 1 hour
  VERY_LONG_TTL: 86400, // 24 hours
  MAX_TTL: 604800, // 7 days
} as const;

/**
 * File Upload Constants
 */
export const FILE_UPLOAD_CONSTANTS = {
  MAX_FILE_SIZE: 10 * 1024 * 1024, // 10MB
  ALLOWED_IMAGE_TYPES: ["image/jpeg", "image/png", "image/gif", "image/webp"],
  ALLOWED_DOCUMENT_TYPES: [
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ],
  ALLOWED_EXCEL_TYPES: [
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ],
  MAX_FILENAME_LENGTH: 255,
} as const;

/**
 * Security Constants
 */
export const SECURITY_CONSTANTS = {
  JWT_BEARER_PREFIX: "Bearer ",
  API_KEY_PREFIX: "ApiKey ",
  BCRYPT_SALT_ROUNDS: 12,
  PASSWORD_MIN_LENGTH: 8,
  PASSWORD_MAX_LENGTH: 128,
  OTP_LENGTH: 6,
  OTP_EXPIRY_MINUTES: 10,
  SESSION_TIMEOUT_MINUTES: 30,
  MAX_LOGIN_ATTEMPTS: 5,
  LOCKOUT_DURATION_MINUTES: 15,
} as const;

/**
 * Validation Constants
 */
// TODO : REMOVE ONCE WE USE NESTJS VALIDATION PIPE
export const VALIDATION_CONSTANTS = {
  EMAIL_REGEX: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  PHONE_REGEX: /^\+?[1-9]\d{1,14}$/,
  UUID_REGEX:
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  SLUG_REGEX: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
  PASSWORD_REGEX:
    /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/,
  MAX_STRING_LENGTH: 1000,
  MAX_TEXT_LENGTH: 10000,
} as const;
