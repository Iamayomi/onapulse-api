import { StructuredLogger } from "../logging/structured-logger";
import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import type { NodeRequest, NodeResponse } from "@nestjs/platform-node";

/**
 * Global exception filter that normalizes both HttpException and
 * unhandled exceptions into a consistent JSON payload.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new StructuredLogger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<NodeResponse>();
    const request = ctx.getRequest<NodeRequest>();

    let status: number;
    let errorBody: Record<string, unknown>;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const responseObj = exception.getResponse();
      errorBody = this.normalizeResponse(responseObj);
      if (status >= 500) {
        this.logger.error(`HTTP ${status} error`, exception.stack);
      }
    } else {
      status = HttpStatus.INTERNAL_SERVER_ERROR;
      errorBody = { message: "Internal Server Error" };
      this.logger.error("Unhandled exception", exception);
    }

    const requestId = this.getRequestId(request);
    const path = request?.originalUrl ?? request?.url ?? "";
    const timestamp = new Date().toISOString();

    response.status(status).json({
      success: false,
      statusCode: status,
      error: this.buildError(errorBody, status, timestamp),
      timestamp,
      path,
      requestId,
    });
  }

  /**
   * Build the nested `error` object documented by IErrorResponse.
   *
   * Exceptions that already carry a structured `error` (e.g. the ValidationPipe
   * factory) are passed through untouched, so a specific code such as
   * VALIDATION_ERROR survives instead of being flattened to a bare status.
   * Everything else falls back to a status-derived code.
   */
  private buildError(
    errorBody: Record<string, unknown>,
    status: number,
    timestamp: string,
  ): { code: string; message: string; details?: Record<string, unknown> } {
    const existing = errorBody.error;
    if (existing && typeof existing === "object" && !Array.isArray(existing)) {
      return existing as {
        code: string;
        message: string;
        details?: Record<string, unknown>;
      };
    }

    // Nest's default HttpException body is `{ message, error: "Bad Request",
    // statusCode }` — `error` is a STRING there, so it must not be mistaken for
    // the structured form above.
    const rawMessage = errorBody.message;
    const message = Array.isArray(rawMessage)
      ? rawMessage.join(", ")
      : typeof rawMessage === "string"
        ? rawMessage
        : `Request failed with status ${status}`;

    return {
      code: this.getErrorCode(status),
      message,
      details: { timestamp, statusCode: status },
    };
  }

  /**
   * Normalize an HttpException response into a plain object.
   */
  private normalizeResponse(
    response: string | object | undefined,
  ): Record<string, unknown> {
    if (typeof response === "string") {
      return { message: response };
    }

    if (response && typeof response === "object") {
      return response as Record<string, unknown>;
    }

    return { message: "Request failed" };
  }

  /**
   * Extract request ID from HTTP headers if present.
   */
  private getRequestId(request?: NodeRequest): string | undefined {
    const header = request?.headers?.["x-request-id"];
    if (!header) return undefined;
    return Array.isArray(header) ? header[0] : header;
  }

  private getErrorCode(status: HttpStatus): string {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return "BAD_REQUEST";
      case HttpStatus.UNAUTHORIZED:
        return "UNAUTHORIZED";
      case HttpStatus.FORBIDDEN:
        return "FORBIDDEN";
      case HttpStatus.NOT_FOUND:
        return "NOT_FOUND";
      case HttpStatus.CONFLICT:
        return "CONFLICT";
      case HttpStatus.UNPROCESSABLE_ENTITY:
        return "VALIDATION_ERROR";
      case HttpStatus.TOO_MANY_REQUESTS:
        return "RATE_LIMIT_EXCEEDED";
      case HttpStatus.INTERNAL_SERVER_ERROR:
        return "INTERNAL_SERVER_ERROR";
      case HttpStatus.SERVICE_UNAVAILABLE:
        return "SERVICE_UNAVAILABLE";
      default:
        return "HTTP_ERROR";
    }
  }

  private extractHeaderValue(
    headerValue: string | string[] | undefined,
  ): string | undefined {
    if (!headerValue) return undefined;
    return Array.isArray(headerValue) ? headerValue[0] : headerValue;
  }
}
