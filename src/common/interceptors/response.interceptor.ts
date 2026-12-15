import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { NodeRequest, NodeResponse } from "@nestjs/platform-node";
import { Observable } from "rxjs";
import { map } from "rxjs/operators";
import { MESSAGE_KEY } from "../decorators";
import { RequestContextUtil } from "../utils/request-context.utils";

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  constructor(private reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const ctx = context.switchToHttp();
    const res = ctx.getResponse<NodeResponse>();
    const req = ctx.getRequest<NodeRequest>();
    const path = req.url;
    const requestId = RequestContextUtil.getRequestId(req);

    return next.handle().pipe(
      map(data => {
        const message = this.reflector.getAllAndOverride<string>(MESSAGE_KEY, [
          context.getHandler(),
          context.getClass(),
        ]);

        if (typeof data === "string" && data.trim().length)
          return {
            success: true,
            statusCode: res.statusCode || 200,
            response: data,
            timestamp: new Date().toISOString(),
            path,
            requestId,
          };

        if (data && typeof data === "object" && "statusCode" in data) {
          const payload = { ...(data as Record<string, unknown>) };
          const payloadStatus =
            typeof payload.statusCode === "number"
              ? payload.statusCode
              : res.statusCode || 200;
          if (payloadStatus >= 400) {
            res.status(payloadStatus);
          }

          if (!("message" in payload) && message) {
            payload.message = message;
          }

          payload.statusCode = payloadStatus;
          payload.timestamp = new Date().toISOString();
          payload.path = path;
          payload.requestId = requestId;

          if (!("success" in payload)) {
            payload.success = payloadStatus < 400;
          }

          return payload;
        }

        if (
          data &&
          typeof data === "object" &&
          ("code" in data || "validationError" in data)
        ) {
          const payloadStatus =
            typeof (data as Record<string, unknown>).statusCode === "number"
              ? ((data as Record<string, unknown>).statusCode as number)
              : res.statusCode || 400;
          res.status(payloadStatus);
          return {
            ...(data as Record<string, unknown>),
            success: false,
            statusCode: payloadStatus,
            timestamp: new Date().toISOString(),
            path,
            requestId,
          };
        }

        return {
          success: true,
          statusCode: res.statusCode || 200,
          message: message,
          data,
          timestamp: new Date().toISOString(),
          path,
          requestId,
        };
      }),
    );
  }
}
