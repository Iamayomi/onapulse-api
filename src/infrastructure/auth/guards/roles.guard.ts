import { ROLES_KEY, UserRole } from "@/common";
import type { AuthenticatedRequest } from "../interface/user-context.interface";
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";

/**
 * ROLE_INTENDS
 * Explicit role hierarchy. A user holding a key role implicitly satisfies every
 * role listed for it (plus itself). ADMIN satisfies USER; USER is standalone.
 */
export const ROLE_INTENDS: Record<UserRole, UserRole[]> = {
  [UserRole.ADMIN]: [UserRole.ADMIN, UserRole.USER],
  [UserRole.USER]: [UserRole.USER],
};

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const requiredRoles = this.reflector.get<string[]>(
      ROLES_KEY,
      ctx.getHandler(),
    );

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const { user } = ctx.switchToHttp().getRequest<AuthenticatedRequest>();

    if (!user) {
      throw new UnauthorizedException();
    }

    // A user satisfies a required role if they hold it directly or via an
    // implicit (hierarchical) grant.
    const userRoles: string[] = user.roles || [];
    const grantedRoles = new Set<string>();
    for (const role of userRoles) {
      for (const implied of ROLE_INTENDS[role as UserRole] || [role]) {
        grantedRoles.add(implied);
      }
    }

    const allowed = requiredRoles.some(required => grantedRoles.has(required));

    if (!allowed) {
      throw new ForbiddenException("Insufficient role");
    }

    return true;
  }
}
