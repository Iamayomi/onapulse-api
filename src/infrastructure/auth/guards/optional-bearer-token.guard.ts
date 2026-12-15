import { Injectable, CanActivate, ExecutionContext } from "@nestjs/common";
import { JwtValidationService } from "../jwt/jwt-validation.service";
import type { AuthenticatedRequest } from "../interface/user-context.interface";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { canUserLogin, isAccountVerified } from "@/common";

/**
 * Guard that authenticates the request when a bearer token is present but
 * allows the request through when no token is supplied. Populates
 * `req.user` only when a valid token is provided.
 */
@Injectable()
export class OptionalBearerTokenGuard implements CanActivate {
  constructor(
    private readonly jwtValidation: JwtValidationService,
    private readonly userRepo: UserRepository,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    const auth = request.headers["authorization"];

    if (!auth || !auth.startsWith("Bearer ")) {
      return true;
    }

    try {
      const token = auth.slice(7);
      const payload = await this.jwtValidation.validateToken(token);

      const user = await this.userRepo.findByIdDomain(payload.sub);
      if (!user || !canUserLogin(user.status) || !isAccountVerified(user)) {
        return true;
      }

      request.user = {
        userId: payload.sub,
        email: payload.email,
        roles: payload.roles,
        sub: payload.sub,
        iss: payload.iss,
        aud: payload.aud as string,
        exp: payload.exp,
        iat: payload.iat,
      };
    } catch {
      // Invalid token on an optional endpoint — treat as guest
    }

    return true;
  }
}
