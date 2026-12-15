/**
 * Redaction utilities for safe logging.
 *
 * Masks sensitive values (passwords/tokens/OTPs/secrets) while preserving
 * structure, so logs remain useful without leaking credentials or PII.
 */

const SENSITIVE_KEY =
  /(pass(word)?|secret|token|otp|authorization|cookie|set-cookie|api[-_]?key|credential|id_token|client_secret|private_key|refresh|jwt|session)/i;

const EMAIL_KEY = /(^|_|-)(email|email_address)($|_|-)/i;

const MAX_STRING_LENGTH = 1024;
const MAX_DEPTH = 6;
const MAX_KEYS = 100;

export const REDACTED = "[REDACTED]";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function maskEmail(value: string): string {
  const [local, domain] = value.split("@");
  if (!domain || !local) return REDACTED;
  const head = local.slice(0, 1);
  return `${head}***@${domain}`;
}

function truncateString(value: string): string {
  if (value.length <= MAX_STRING_LENGTH) return value;
  return `${value.slice(0, MAX_STRING_LENGTH)}…[truncated ${value.length - MAX_STRING_LENGTH} chars]`;
}

function redactString(value: string, key?: string): string {
  const truncated = truncateString(value);
  if (key && EMAIL_KEY.test(key) && truncated.includes("@")) {
    return maskEmail(truncated);
  }
  return truncated;
}

/**
 * Deep-redact a value for logging. Sensitive keys are masked; long strings are
 * truncated; circular references are marked. The input is never mutated.
 */
export function redact(value: unknown, depth = 0, seen: WeakSet<object> = new WeakSet()): unknown {
  if (value === null || value === undefined) return value;

  if (typeof value === "string") return redactString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "symbol" || typeof value === "function") return `[${typeof value}]`;

  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: truncateString(value.message),
      stack: typeof value.stack === "string" ? truncateString(value.stack) : undefined,
    };
  }
  if (Buffer.isBuffer(value)) return `[buffer ${value.length} bytes]`;

  if (depth >= MAX_DEPTH) return "[TruncatedDepth]";

  if (Array.isArray(value)) {
    if (seen.has(value)) return "[Circular]";
    seen.add(value);
    return value.slice(0, MAX_KEYS).map((item) => redact(item, depth + 1, seen));
  }

  if (isPlainObject(value)) {
    if (seen.has(value)) return "[Circular]";
    seen.add(value);
    const entries = Object.entries(value).slice(0, MAX_KEYS);
    const out: Record<string, unknown> = {};
    for (const [k, v] of entries) {
      if (SENSITIVE_KEY.test(k)) {
        out[k] = REDACTED;
      } else {
        out[k] = redact(v, depth + 1, seen);
      }
    }
    return out;
  }

  // For non-plain objects (e.g. request/response classes), log a safe summary.
  const name = (value as { constructor?: { name?: string } }).constructor?.name || "Object";
  return `[${name}]`;
}

/**
 * Redact a headers-like object, keeping only safe/known metadata headers.
 */
export function redactHeaders(
  headers: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!headers) return undefined;
  const allow = new Set([
    "accept",
    "accept-encoding",
    "accept-language",
    "content-length",
    "content-type",
    "host",
    "origin",
    "referer",
    "user-agent",
    "x-correlation-id",
    "x-forwarded-for",
    "x-forwarded-proto",
    "x-real-ip",
    "x-request-id",
  ]);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(headers)) {
    const key = k.toLowerCase();
    if (SENSITIVE_KEY.test(key)) {
      out[key] = REDACTED;
    } else if (allow.has(key)) {
      out[key] = redact(v);
    }
    // other headers are dropped (deny-by-default)
  }
  return out;
}
