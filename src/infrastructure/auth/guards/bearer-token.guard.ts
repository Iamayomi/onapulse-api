import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtValidationService } from "../jwt/jwt-validation.service";
import { IS_PUBLIC_KEY } from "@/common/decorators/auth.decorator";
import type {
  AuthenticatedRequest,
  UserContext,
} from "../interface/user-context.interface";
import { JwtPayload } from "../interface/jwt-payload.interface";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { canUserLogin, isAccountVerified, UserStatus } from "@/common";

export { UserContext } from "../interface/user-context.interface";

@Injectable()
export class BearerTokenGuard implements CanActivate {
  constructor(
    private readonly jwtValidation: JwtValidationService,
    private readonly reflector: Reflector,
    private readonly userRepo: UserRepository,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);

    if (isPublic) {
      const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
      const auth = request.headers["authorization"];
      if (auth?.startsWith("Bearer ")) {
        try {
          const payload = await this.jwtValidation.validateToken(auth.slice(7));
          request.user = this.buildUserContext(payload);
        } catch {
          // Public route: ignore missing/invalid tokens, stay anonymous.
        }
      }
      return true;
    }

    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();

    const auth = request.headers["authorization"];
    if (!auth || !auth.startsWith("Bearer ")) {
      throw new UnauthorizedException("Bearer token required");
    }

    const payload = await this.jwtValidation.validateToken(auth.slice(7));

    await this.assertAccountActive(payload.sub);

    request.user = this.buildUserContext(payload);
    return true;
  }

  private async assertAccountActive(userId: string): Promise<void> {
    const user = await this.userRepo.findByIdDomain(userId);
    if (!user) {
      throw new UnauthorizedException("User account not found.");
    }
    if (!canUserLogin(user.status)) {
      throw new UnauthorizedException(
        user.status === UserStatus.PENDING_VERIFICATION
          ? "Please verify your email address before signing in."
          : `Account is ${user.status}. Access denied.`,
      );
    }
    if (!isAccountVerified(user)) {
      throw new UnauthorizedException(
        "Please verify your email address before signing in.",
      );
    }
  }

  private buildUserContext(payload: JwtPayload): UserContext {
    return {
      userId: payload.sub,
      email: payload.email,
      roles: payload.roles ?? [],
      sub: payload.sub,
      iss: payload.iss,
      aud: payload.aud as string,
      exp: payload.exp,
      iat: payload.iat,
      jti: payload.jti,
    };
  }
}

