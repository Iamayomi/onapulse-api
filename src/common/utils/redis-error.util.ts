/**
 * Connection-level Redis/ioredis failures that are expected to resolve on their
 * own via ioredis' retry strategy (e.g. a pooler that is briefly unreachable at
 * boot). These should not be logged at error severity — otherwise a flaky
 * upstream connection floods the logs with scary stack traces while the client
 * quietly reconnects and recovers.
 */
const TRANSIENT_REDIS_ERROR_CODES = new Set([
  "ETIMEDOUT",
  "ECONNREFUSED",
  "ECONNRESET",
  "ECONNABORTED",
  "ENETUNREACH",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EPIPE",
]);

const TRANSIENT_REDIS_ERROR_PATTERNS = [
  /connection is closed/i,
  /connection is in (?:re)?connecting/i,
  /stream isn't writeable/i,
  /read ECONNRESET/i,
  /connect ETIMEDOUT/i,
  /connect ECONNREFUSED/i,
];

export function isTransientRedisError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const code = (error as NodeJS.ErrnoException).code;
  if (code && TRANSIENT_REDIS_ERROR_CODES.has(code)) {
    return true;
  }

  return TRANSIENT_REDIS_ERROR_PATTERNS.some(pattern =>
    pattern.test(error.message),
  );
}

/**
 * Extract the `code`/`errno` from an ioredis error for structured logging,
 * falling back to the error name.
 */
export function redisErrorCode(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code) return code;
    return error.name;
  }
  return "UnknownError";
}
