import { createParamDecorator, ExecutionContext, SetMetadata } from "@nestjs/common";
import { MembershipRole } from "@/common";

export interface OrganizationContext {
  organizationId: string;
  userId: string;
  role: MembershipRole;
  membershipId: string;
}

export const ORGANIZATION_ROLES_KEY = "organization_roles";

/**
 * Require one of these organization membership roles on an org-scoped route.
 * Used together with OrganizationContextGuard.
 */
export const OrgRoles = (...roles: MembershipRole[]) =>
  SetMetadata(ORGANIZATION_ROLES_KEY, roles);

/**
 * Extract the validated organization context (set by OrganizationContextGuard).
 */
export const OrgContext = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): OrganizationContext | undefined => {
    const request = ctx.switchToHttp().getRequest<any>();
    return request.organizationContext;
  },
);

/**
 * Extract the validated organization id from the resolved tenant context.
 */
export const OrgId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | undefined => {
    const request = ctx.switchToHttp().getRequest<any>();
    return request.organizationContext?.organizationId;
  },
);
