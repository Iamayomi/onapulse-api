import { ConflictException, BadRequestException } from "@nestjs/common";
import { StructuredLogger } from "../logging/structured-logger";

import { RequestContextUtil } from "../utils/request-context.utils";

export class ResponseHelper {
  // Generic success response matching ResponseInterceptor format
  static success(
    message: string,
    data?: any,
    statusCode: number = 200,
    path?: string,
    requestId?: string,
  ) {
    return {
      success: true,
      statusCode,
      message,
      data: data || null,
      timestamp: new Date().toISOString(),
      path,
      requestId,
    };
  }

  // String response matching ResponseInterceptor format
  static stringResponse(
    response: string,
    statusCode: number = 200,
    path?: string,
    requestId?: string,
  ) {
    return {
      success: true,
      statusCode,
      response,
      timestamp: new Date().toISOString(),
      path,
      requestId,
    };
  }

  // Generic error responses following Google gRPC error patterns
  static alreadyExists(
    message: string,
    resource: string,
    identifier: string,
    statusCode: number = 409,
    path?: string,
    requestId?: string,
  ) {
    return {
      success: false,
      statusCode,
      message,
      validationError: [
        {
          field: resource,
          message: `${resource} ${identifier} already exists`,
        },
      ],
      timestamp: new Date().toISOString(),
      path,
      requestId,
    };
  }

  static invalidArgument(
    message: string,
    fieldViolations?: Array<{ field: string; message: string }>,
    statusCode: number = 400,
    path?: string,
    requestId?: string,
  ) {
    return {
      success: false,
      statusCode,
      message,
      validationError: fieldViolations || [],
      timestamp: new Date().toISOString(),
      path,
      requestId,
    };
  }

  static internal(
    message: string,
    statusCode: number = 500,
    path?: string,
    requestId?: string,
  ) {
    return {
      success: false,
      statusCode,
      message,
      timestamp: new Date().toISOString(),
      path,
      requestId,
    };
  }

  static notFound(
    message: string,
    statusCode: number = 404,
    path?: string,
    requestId?: string,
  ) {
    return {
      success: false,
      statusCode,
      message,
      timestamp: new Date().toISOString(),
      path,
      requestId,
    };
  }

  static unauthenticated(
    message: string,
    statusCode: number = 401,
    path?: string,
    requestId?: string,
  ) {
    return {
      success: false,
      statusCode,
      message,
      timestamp: new Date().toISOString(),
      path,
      requestId,
    };
  }

  static permissionDenied(
    message: string,
    statusCode: number = 403,
    path?: string,
    requestId?: string,
  ) {
    return {
      success: false,
      statusCode,
      message,
      timestamp: new Date().toISOString(),
      path,
      requestId,
    };
  }

  // Handle PostgreSQL/TypeORM validation errors
  static handleValidationError(
    error: Error,
    statusCode: number = 400,
    path?: string,
    requestId?: string,
  ) {
    const validationError: Array<{ field: string; message: string }> = [];

    // Parse TypeORM validation error message
    if (error.message.includes("validation failed:")) {
      const errorParts = error.message.split("validation failed:")[1];
      const fieldErrors = errorParts.split(",");

      for (const fieldError of fieldErrors) {
        const trimmed = fieldError.trim();
        const colonIndex = trimmed.indexOf(":");
        if (colonIndex > 0) {
          const field = trimmed.substring(0, colonIndex).trim();
          const message = trimmed.substring(colonIndex + 1).trim();

          validationError.push({
            field,
            message: message || `${field} validation failed`,
          });
        }
      }
    }

    return this.invalidArgument(
      "Validation failed",
      validationError,
      statusCode,
      path,
      requestId,
    );
  }

  // Generic error handler that can be used by any use case
  static handleError(
    error: unknown,
    context: {
      operation: string;
      identifier?: string;
      statusCode?: number;
      path?: string;
      requestId?: string;
    },
    logger: StructuredLogger,
    customErrorMap?: (error: unknown) => any,
  ) {
    // Detect plain error objects
    const isGrpcError =
      error &&
      typeof error === "object" &&
      "code" in (error as any) &&
      "message" in (error as any);

    const logErr =
      error instanceof Error
        ? error
        : isGrpcError
          ? new Error((error as any).message)
          : new Error(String(error));

    logger.error(`${context.operation} failed`, logErr, {
      operation: context.operation,
      identifier: context.identifier,
      error_type: isGrpcError
        ? `GrpcError(${(error as any).code})`
        : error?.constructor?.name || "Unknown",
      error_message: isGrpcError
        ? String((error as any).message)
        : error instanceof Error
          ? error.message
          : String(error),
    });

    // Use custom error mapping if provided
    if (customErrorMap) {
      return customErrorMap(error);
    }

    // If a structured error object was thrown upstream, pass it through
    if (isGrpcError) {
      return error as any;
    }

    const statusCode = context.statusCode || 500;
    const path = context.path;
    const requestId = context.requestId;

    // Default error handling
    if (error instanceof ConflictException) {
      return this.alreadyExists(
        error.message,
        "Resource",
        context.identifier || "",
        statusCode,
        path,
        requestId,
      );
    }

    if (error instanceof BadRequestException) {
      return this.invalidArgument(
        error.message,
        undefined,
        statusCode,
        path,
        requestId,
      );
    }

    // Handle TypeORM validation errors
    if (error instanceof Error && error.name === "ValidationError") {
      return this.handleValidationError(error, statusCode, path, requestId);
    }

    return this.internal(
      `${context.operation} failed due to internal error`,
      statusCode,
      path,
      requestId,
    );
  }

  // Build standard response structure matching ResponseInterceptor
  static buildResponse(
    statusCode: number,
    message?: string,
    data?: any,
    path?: string,
    requestId?: string,
  ) {
    return {
      success: statusCode < 400,
      statusCode,
      message: message || null,
      data: data || null,
      timestamp: new Date().toISOString(),
      path,
      requestId,
    };
  }

  // Map error code to HTTP status code
  private static mapCodeToStatus(code?: string): number {
    switch (code) {
      case "INVALID_ARGUMENT":
        return 400;
      case "UNAUTHENTICATED":
        return 401;
      case "PERMISSION_DENIED":
        return 403;
      case "NOT_FOUND":
        return 404;
      case "ALREADY_EXISTS":
        return 409;
      case "FAILED_PRECONDITION":
        return 412;
      case "UNAVAILABLE":
        return 503;
      default:
        return 500;
    }
  }

  // Build error base from structured error object
  static buildErrorBase(
    structuredError: {
      code?: string;
      message?: string;
      validationError?: any[];
    },
    request?: any,
  ) {
    return {
      success: false,
      message: structuredError?.message || "Operation failed",
      code: structuredError?.code || "INTERNAL",
      statusCode: this.mapCodeToStatus(structuredError?.code),
      timestamp: new Date().toISOString(),
      requestId: RequestContextUtil.getRequestId(request),
      validationError: structuredError?.validationError || [],
    } as any;
  }

  // Convenience: build full error response from unknown error
  static errorResponse(
    error: unknown,
    context: { operation: string; identifier?: string },
    logger: StructuredLogger,
    request: any,
    errorTemplate: any,
    customErrorMap?: (error: unknown) => any,
  ) {
    const structuredError = this.handleError(
      error,
      context,
      logger,
      customErrorMap,
    );
    const base = this.buildErrorBase(structuredError, request);
    return this.buildResponse(base, errorTemplate);
  }
}
