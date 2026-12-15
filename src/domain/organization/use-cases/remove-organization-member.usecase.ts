import { Injectable } from "@nestjs/common";
import { MembershipStatus } from "@/common";
import { IApiResponse } from "@/common/interface/response.interface";
import { StructuredLogger } from "@/common/logging/structured-logger";
import {
  ResponseBuilder,
  createConflictError,
  createNotFoundError,
  createPermissionDeniedError,
} from "@/common/responses";
import { RecordAuditEventService } from "@/domain/audit/record-audit-event.service";
import { OrganizationMembershipRepository } from "@/infrastructure/database/organization-membership/organization-membership.repository";
import { RemoveOrganizationMemberInput } from "../interface/organization.interface";
import { OrganizationPolicy } from "../policies/organization.policy";

/**
 * RemoveOrganizationMemberUseCase
 * Revokes a membership. The row is kept with status `revoked` so the history
 * stays intact and re-adding the same person reuses the row.
 *
 * Guards: only owners can remove owners, and the last active owner cannot be
 * removed.
 */
@Injectable()
export class RemoveOrganizationMemberUseCase {
  private readonly logger = new StructuredLogger(
    RemoveOrganizationMemberUseCase.name,
  );

  constructor(
    private readonly membershipRepo: OrganizationMembershipRepository,
    private readonly policy: OrganizationPolicy,
    private readonly audit: RecordAuditEventService,
  ) {}

  async execute(input: RemoveOrganizationMemberInput): Promise<IApiResponse> {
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

      const target = await this.membershipRepo.findMembershipDomain(
        input.organizationId,
        input.memberUserId,
      );

      if (!target || !target.isActive) {
        return ResponseBuilder.error(
          createNotFoundError("Membership", "userId"),
        );
      }

      if (target.isOwner) {
        if (!this.policy.canGrantOwnership(actor.role)) {
          return ResponseBuilder.error(
            createPermissionDeniedError("Only an owner can remove an owner"),
          );
        }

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

      await this.membershipRepo.updateStatus(
        input.organizationId,
        input.memberUserId,
        MembershipStatus.REVOKED,
      );

      await this.audit.record({
        organization_id: input.organizationId,
        actor_user_id: input.actorUserId,
        action: "membership.revoked",
        resource_type: "organization_membership",
        resource_id: input.memberUserId,
        metadata: {
          memberUserId: input.memberUserId,
          role: target.role,
        },
        request_id: input.requestId,
      });

      return ResponseBuilder.success(null, "Member removed successfully");
    } catch (error) {
      this.logger.error("Remove organization member failed", error);
      return ResponseBuilder.internalError(
        "Failed to remove organization member",
      );
    }
  }
}
