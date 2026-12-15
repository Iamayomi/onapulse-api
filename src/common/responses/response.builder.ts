/**
 * Response Builder for REST API
 * Builds standardized REST responses matching ResponseInterceptor format
 */
export class ResponseBuilder {
  /**
   * Build success response with data
   */
  static success<T extends Record<string, any>>(
    data: T,
    message: string = "Success",
    statusCode: number = 200,
    path?: string,
    requestId?: string,
  ): {
    /** Narrowed to the literal so callers can rely on the success branch. */
    success: true;
    statusCode: number;
    message: string;
    data: T;
    timestamp?: string;
    path?: string;
    requestId?: string;
  } {
    return {
      success: true,
      statusCode,
      message,
      data,
      timestamp: new Date().toISOString(),
      path,
      requestId,
    };
  }

  /**
   * Build string response
   */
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

  /**
   * Build error response with generic type support
   * Accepts either ErrorDefinition object or legacy string message
   */
  static error<TResponse = any>(
    errorDefOrType: any,
    statusCode?: number,
    data?: any,
    path?: string,
    requestId?: string,
  ): TResponse {
    // If string, treat as legacy (for backward compatibility)
    // Otherwise use the object directly as ErrorDefinition
    const errorDef =
      typeof errorDefOrType === "string"
        ? {
            message: errorDefOrType,
            // eslint-disable-next-line prefer-rest-params
            code: arguments[1], // code parameter (legacy)
            // eslint-disable-next-line prefer-rest-params
            statusCode: arguments[2], // statusCode parameter (legacy)
          }
        : errorDefOrType;

    return {
      success: false as const,
      statusCode: errorDef.statusCode,
      // Nested per IErrorResponse / IErrorDetails. The code was previously
      // dropped entirely, so no client could branch on a machine-readable code.
      error: {
        code: errorDef.code,
        message: errorDef.message,
        ...(errorDef.validationError && {
          details: { fields: errorDef.validationError },
        }),
      },
      ...(data && { data }),
      timestamp: new Date().toISOString(),
      path,
      requestId,
    } as TResponse;
  }

  /**
   * Build validation error response
   */
  static validationError(
    message: string,
    validationError: Array<{ field: string; message: string }> = [],
    statusCode: number = 400,
    path?: string,
    requestId?: string,
  ) {
    return {
      success: false,
      statusCode,
      error: {
        code: "VALIDATION_ERROR",
        message,
        ...(validationError.length > 0 && {
          details: { fields: validationError },
        }),
      },
      timestamp: new Date().toISOString(),
      path,
      requestId,
    };
  }

  /**
   * Build paginated response
   */
  static paginated<T = any>(
    data: T[],
    total: number,
    page: number,
    limit: number,
    message: string = "Success",
    statusCode: number = 200,
    path?: string,
    requestId?: string,
  ) {
    const totalPages = Math.ceil(total / limit);
    return {
      success: true,
      statusCode,
      message,
      data,
      meta: {
        page,
        limit,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrevious: page > 1,
      },
      timestamp: new Date().toISOString(),
      path,
      requestId,
    };
  }

  /**
   * Build not found error response with generic type support
   */
  static notFound<TResponse = any>(
    message: string = "Resource not found",
    path?: string,
    requestId?: string,
  ): TResponse {
    return this.error<TResponse>(
      {
        message,
        code: "NOT_FOUND",
        statusCode: 404,
      },
      404,
      undefined,
      path,
      requestId,
    );
  }

  /**
   * Build unauthorized error response with generic type support
   */
  static unauthorized<TResponse = any>(
    message: string = "Unauthorized",
    path?: string,
    requestId?: string,
  ): TResponse {
    return this.error<TResponse>(
      {
        message,
        code: "UNAUTHENTICATED",
        statusCode: 401,
      },
      401,
      undefined,
      path,
      requestId,
    );
  }

  /**
   * Build forbidden error response with generic type support
   */
  static forbidden<TResponse = any>(
    message: string = "Forbidden",
    path?: string,
    requestId?: string,
  ): TResponse {
    return this.error<TResponse>(
      {
        message,
        code: "PERMISSION_DENIED",
        statusCode: 403,
      },
      403,
      undefined,
      path,
      requestId,
    );
  }

  /**
   * Build conflict error response with generic type support
   */
  static conflict<TResponse = any>(
    message: string = "Resource already exists",
    data?: any,
    path?: string,
    requestId?: string,
  ): TResponse {
    return this.error<TResponse>(
      {
        message,
        code: "ALREADY_EXISTS",
        statusCode: 409,
      },
      409,
      data,
      path,
      requestId,
    );
  }

  /**
   * Build internal server error response with generic type support
   */
  static internalError<TResponse = any>(
    message: string = "Internal server error",
    path?: string,
    requestId?: string,
  ): TResponse {
    return this.error<TResponse>(
      {
        message,
        code: "INTERNAL",
        statusCode: 500,
      },
      500,
      undefined,
      path,
      requestId,
    );
  }
}
