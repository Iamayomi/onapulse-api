import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { MembershipRole } from "@/common";
import { IS_PUBLIC_KEY } from "@/common/decorators/auth.decorator";
import {
  ORGANIZATION_ROLES_KEY,
  OrganizationContext,
} from "@/common/decorators/organization.decorator";
import { OrganizationRepository } from "@/infrastructure/database/organization/organization.repository";
import { OrganizationMembershipRepository } from "@/infrastructure/database/organization-membership/organization-membership.repository";
import { UserContext } from "./bearer-token.guard";

type OrgRequest = {
  params: Record<string, string | undefined>;
  headers: Record<string, string | string[] | undefined>;
  user?: UserContext;
  organizationContext?: OrganizationContext;
};

/**
 * OrganizationContextGuard
 * Resolves tenant context from an ACTIVE membership. The organization id is
 * accepted from the `:organizationId` route param or `x-organization-id` header,
 * but it is NEVER trusted as proof of access — access is granted only when the
 * authenticated user has an active membership for that organization.
 *
 * Use after BearerTokenGuard (requires request.user).
 */
@Injectable()
export class OrganizationContextGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly membershipRepo: OrganizationMembershipRepository,
    private readonly organizationRepo: OrganizationRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<OrgRequest>();
    const user = req.user;
    if (!user?.userId) {
      throw new ForbiddenException("Authentication required");
    }

    const organizationId = this.resolveOrganizationId(req);
    if (!organizationId) {
      throw new ForbiddenException("Organization context is required");
    }

    // Deny-by-default: membership is the source of truth for tenant access.
    const membership = await this.membershipRepo.findActiveMembershipDomain(
      organizationId,
      user.userId,
    );
    if (!membership) {
      // Generic denial to avoid revealing whether the organization exists.
      throw new ForbiddenException("You do not have access to this organization");
    }

    // Ensure the organization itself exists (defensive; FK should prevent this).
    const organization = await this.organizationRepo.findByIdDomain(organizationId);
    if (!organization || !organization.isActive) {
      throw new ForbiddenException("You do not have access to this organization");
    }

    const requiredRoles = this.reflector.getAllAndOverride<MembershipRole[] | undefined>(
      ORGANIZATION_ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (requiredRoles && requiredRoles.length > 0 && !requiredRoles.includes(membership.role)) {
      throw new ForbiddenException(
        "You do not have permission to perform this action in this organization",
      );
    }

    req.organizationContext = {
      organizationId,
      userId: user.userId,
      role: membership.role,
      membershipId: membership.id,
    };

    return true;
  }

  private resolveOrganizationId(req: OrgRequest): string | undefined {
    const param =
      req.params?.organizationId ?? req.params?.orgId ?? req.params?.idFromOrg;
    const header = req.headers["x-organization-id"];
    const headerValue = Array.isArray(header) ? header[0] : header;
    const value = (param ?? headerValue ?? "").trim();
    return value || undefined;
  }
}
