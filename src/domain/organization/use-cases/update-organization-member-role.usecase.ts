import { Injectable } from "@nestjs/common";
import { MembershipRole } from "@/common";
import { IApiResponse } from "@/common/interface/response.interface";
import { StructuredLogger } from "@/common/logging/structured-logger";
import {
  ResponseBuilder,
  createConflictError,
  createInvalidError,
  createNotFoundError,
  createPermissionDeniedError,
} from "@/common/responses";
import { RecordAuditEventService } from "@/domain/audit/record-audit-event.service";
import { OrganizationMembershipRepository } from "@/infrastructure/database/organization-membership/organization-membership.repository";
import { MembershipMutationData } from "../interface/organization-membership.interface";
import { UpdateOrganizationMemberRoleInput } from "../interface/organization.interface";
import { OrganizationPolicy } from "../policies/organization.policy";

/**
 * UpdateOrganizationMemberRoleUseCase
 * Changes a member's role, enforcing the ownership invariants:
 * - only owners can grant or alter the owner role;
 * - an organization always keeps at least one active owner.
 */
@Injectable()
export class UpdateOrganizationMemberRoleUseCase {
  private readonly logger = new StructuredLogger(
    UpdateOrganizationMemberRoleUseCase.name,
  );

  constructor(
    private readonly membershipRepo: OrganizationMembershipRepository,
    private readonly policy: OrganizationPolicy,
    private readonly audit: RecordAuditEventService,
  ) {}

  async execute(
    input: UpdateOrganizationMemberRoleInput,
  ): Promise<IApiResponse<MembershipMutationData>> {
    try {
      const actor = await this.membershipRepo.findActiveMembershipDomain(
        input.organizationId,
        input.actorUserId,
      );

      if (!actor || !this.policy.canManageMembers(actor.role)) {
        return ResponseBuilder.error(
          createPermissionDeniedError(
            "You do not have permission to manage members of this organization",
          ),
        );
      }

      if (!Object.values(MembershipRole).includes(input.role)) {
        return ResponseBuilder.error(createInvalidError("role", "Unknown role"));
      }

      const target = await this.membershipRepo.findMembershipDomain(
        input.organizationId,
        input.memberUserId,
      );

      if (!target || !target.isActive) {
        return ResponseBuilder.error(
          createNotFoundError("Membership", "userId"),
        );
      }

      const actorCanManageOwnership = this.policy.canGrantOwnership(
        actor.role,
      );
      if (
        (target.isOwner || input.role === MembershipRole.OWNER) &&
        !actorCanManageOwnership
      ) {
        return ResponseBuilder.error(
          createPermissionDeniedError(
            "Only an owner can change the owner role",
          ),
        );
      }

      if (target.role === input.role) {
        return ResponseBuilder.success(
          { membership: target.toJSON() },
          "Member role unchanged",
        );
      }

      if (target.isOwner) {
        const owners = await this.membershipRepo.countActiveOwners(
          input.organizationId,
        );
        if (owners <= 1) {
          return ResponseBuilder.error(
            createConflictError(
              "An organization must keep at least one owner",
            ),
          );
        }
      }

      const updated = await this.membershipRepo.updateRole(
        input.organizationId,
        input.memberUserId,
        input.role,
      );

      if (!updated) {
        return ResponseBuilder.error(
          createNotFoundError("Membership", "userId"),
        );
      }

      await this.audit.record({
        organization_id: input.organizationId,
        actor_user_id: input.actorUserId,
        action: "membership.role_changed",
        resource_type: "organization_membership",
        resource_id: input.memberUserId,
        metadata: {
          memberUserId: input.memberUserId,
          from: target.role,
          to: input.role,
        },
        request_id: input.requestId,
      });

      return ResponseBuilder.success(
        { membership: updated.toJSON() },
        "Member role updated successfully",
      );
    } catch (error) {
      this.logger.error("Update organization member role failed", error);
      return ResponseBuilder.internalError(
        "Failed to update organization member role",
      );
    }
  }
}
