import { StructuredLogger } from "../logging/structured-logger";
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from "@nestjs/common";
import type { NodeRequest, NodeResponse } from "@nestjs/platform-node";
import { Observable } from "rxjs";
import { tap } from "rxjs/operators";
import { RequestContextUtil } from "../utils/request-context.utils";

type RequestWithUser = NodeRequest & { user?: { id?: string } };

/**
 * Logs request/response metadata for monitoring and security auditing.
 *
 * Intentionally logs metadata only (no request/response bodies) to avoid leaking
 * secrets/PII (passwords, OTPs, tokens). Auth outcomes and security signals are
 * recorded separately via audit events.
 */
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new StructuredLogger(LoggingInterceptor.name);

  // High-frequency probe endpoints: skip success logs to avoid noise/cost, but
  // ALWAYS log failures so a broken health check is still visible.
  private static readonly SKIP_SUCCESS_PATHS = new Set([
    "/health",
    "/healthz",
    "/live",
    "/livez",
    "/ready",
    "/readyz",
    "/metrics",
  ]);

  // Optional sampling for very chatty successful requests (never samples
  // failures). Disabled by default (rate = 1.0 = log all).
  private readonly successSampleRate = this.readSampleRate();

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const response = context.switchToHttp().getResponse<NodeResponse>();
    const { method, ip, headers } = request;
    const url = request.originalUrl ?? request.url;
    const path = this.pathOf(url);
    const user_agent = this.headerValue(headers["user-agent"]);
    const startTime = Date.now();

    const request_id = RequestContextUtil.getRequestId(request);
    const correlation_id =
      this.headerValue(headers["x-correlation-id"]) || request_id;
    const user_id = request.user?.id;
    const skipSuccess = LoggingInterceptor.SKIP_SUCCESS_PATHS.has(path);

    if (!skipSuccess && this.shouldLogSuccess(request_id)) {
      this.logger.info("http.request.received", {
        outcome: "received",
        method,
        path,
        url,
        ip,
        user_agent,
        user_id,
        request_id,
        correlation_id,
      });
    }

    return next.handle().pipe(
      tap({
        next: () => {
          const status_code = response.statusCode;
          const isFailureStatus = status_code >= 400;

          // Skip noisy probe successes, but ALWAYS log failures (bad status).
          if (skipSuccess && !isFailureStatus) return;
          if (!isFailureStatus && !this.shouldLogSuccess(request_id)) return;

          this.logger.info("http.request.completed", {
            outcome: isFailureStatus ? "failure" : "success",
            method,
            path,
            url,
            status_code,
            ip,
            user_agent,
            user_id,
            request_id,
            correlation_id,
            duration_ms: Date.now() - startTime,
            content_length: this.headerValue(
              response.getHeader?.("content-length") as
                | string
                | string[]
                | undefined,
            ),
          });
        },
        error: (error: unknown) => {
          // Failures are ALWAYS logged (even for health/metrics probes).
          const err = error instanceof Error ? error : new Error(String(error));
          const status_code = this.resolveErrorStatus(error, response.statusCode);
          this.logger.warn("http.request.failed", {
            outcome: "failure",
            method,
            path,
            url,
            status_code,
            ip,
            user_agent,
            user_id,
            request_id,
            correlation_id,
            duration_ms: Date.now() - startTime,
            error_name: err.name,
            error_message: err.message,
          });
        },
      }),
    );
  }

  private headerValue(
    value: string | string[] | number | undefined,
  ): string | undefined {
    if (value === undefined) return undefined;
    if (Array.isArray(value)) return value[0];
    return String(value);
  }

  private resolveErrorStatus(error: unknown, fallback: number): number {
    if (
      typeof error === "object" &&
      error !== null &&
      "getStatus" in error &&
      typeof (error as { getStatus?: unknown }).getStatus === "function"
    ) {
      const status = (error as { getStatus: () => unknown }).getStatus();
      if (typeof status === "number") return status;
    }
    if (
      typeof error === "object" &&
      error !== null &&
      "status" in error &&
      typeof (error as { status?: unknown }).status === "number"
    ) {
      return (error as { status: number }).status;
    }
    return fallback >= 400 ? fallback : 500;
  }

  private pathOf(url: string): string {
    const q = url.indexOf("?");
    const path = (q === -1 ? url : url.slice(0, q)) || "/";
    // normalize trailing slash (except root)
    return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
  }

  private shouldLogSuccess(requestId?: string): boolean {
    const rate = this.successSampleRate;
    if (rate >= 1) return true;
    if (rate <= 0) return false;
    // Deterministic per request id so "received" and "completed" agree.
    const key = requestId ?? Math.random().toString(36);
    let hash = 0;
    for (let i = 0; i < key.length; i++) {
      hash = (hash * 31 + key.charCodeAt(i)) | 0;
    }
    const bucket = (hash >>> 0) % 10000; // 0..9999
    return bucket < Math.floor(rate * 10000);
  }

  private readSampleRate(): number {
    const raw = process.env.LOG_SUCCESS_SAMPLE_RATE;
    if (raw === undefined || raw === "") return 1;
    const n = Number(raw);
    if (!Number.isFinite(n)) return 1;
    return Math.min(1, Math.max(0, n));
  }
}
