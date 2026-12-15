import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from "@nestjs/common";

/**
 * Public endpoint metadata key
 */
export const IS_PUBLIC_KEY = "isPublic";

/**
 * Mark endpoint as public (no auth required)
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Message metadata key
 */
export const MESSAGE_KEY = "message";

/**
 * Set default success message for response
 */
export const Message = (message: string = "Success") =>
  SetMetadata(MESSAGE_KEY, message);

/**
 * Extract user ID from authenticated HTTP context
 */
export const HttpUserId = createParamDecorator(
  (data: unknown, ctx: ExecutionContext): string | undefined => {
    const request = ctx.switchToHttp().getRequest<any>();
    return request.user?.userId;
  },
);

/**
 * Extract user email from authenticated HTTP context
 */
export const HttpUserEmail = createParamDecorator(
  (data: unknown, ctx: ExecutionContext): string | undefined => {
    const request = ctx.switchToHttp().getRequest<any>();
    return request.user?.email;
  },
);

/**
 * Extract full user context from authenticated HTTP context
 */
export const HttpUser = createParamDecorator(
  (data: unknown, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest<any>();
    return request.user;
  },
);

/**
 * Extract bearer token from request
 */
export const HttpBearerToken = createParamDecorator(
  (data: unknown, ctx: ExecutionContext): string | undefined => {
    const request = ctx.switchToHttp().getRequest<any>();
    const auth = request.headers.authorization;
    return auth?.replace("Bearer ", "");
  },
);

/**
 * Extract correlation ID from request header
 */
export const CorrelationId = createParamDecorator(
  (data: unknown, ctx: ExecutionContext): string | undefined => {
    const request = ctx.switchToHttp().getRequest<any>();
    return (
      (request.headers["x-correlation-id"] as string) ||
      (request.headers["x-request-id"] as string) ||
      undefined
    );
  },
);
