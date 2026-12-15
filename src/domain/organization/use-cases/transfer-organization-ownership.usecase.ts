import { Injectable } from "@nestjs/common";
import { MembershipRole } from "@/common";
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
import {
  TransferOrganizationOwnershipData,
  TransferOrganizationOwnershipInput,
} from "../interface/organization.interface";
import { OrganizationPolicy } from "../policies/organization.policy";

/**
 * TransferOrganizationOwnershipUseCase
 * Promotes another active member to owner and demotes the caller to admin.
 *
 * Order matters: the new owner is written first and the previous owner second,
 * so the organization never loses its last owner if the second write fails.
 */
@Injectable()
export class TransferOrganizationOwnershipUseCase {
  private readonly logger = new StructuredLogger(
    TransferOrganizationOwnershipUseCase.name,
  );

  constructor(
    private readonly membershipRepo: OrganizationMembershipRepository,
    private readonly policy: OrganizationPolicy,
    private readonly audit: RecordAuditEventService,
  ) {}

  async execute(
    input: TransferOrganizationOwnershipInput,
  ): Promise<IApiResponse<TransferOrganizationOwnershipData>> {
    try {
      const actor = await this.membershipRepo.findActiveMembershipDomain(
        input.organizationId,
        input.actorUserId,
      );

      if (!actor || !this.policy.canManageWorkspace(actor.role)) {
        return ResponseBuilder.error(
          createPermissionDeniedError(
            "Only an owner can transfer ownership of this organization",
          ),
        );
      }

      if (input.newOwnerUserId === input.actorUserId) {
        return ResponseBuilder.error(
          createConflictError("You already own this organization"),
        );
      }

      const target = await this.membershipRepo.findMembershipDomain(
        input.organizationId,
        input.newOwnerUserId,
      );

      if (!target || !target.isActive) {
        return ResponseBuilder.error(
          createNotFoundError("Membership", "userId"),
        );
      }

      await this.membershipRepo.updateRole(
        input.organizationId,
        input.newOwnerUserId,
        MembershipRole.OWNER,
      );
      await this.membershipRepo.updateRole(
        input.organizationId,
        input.actorUserId,
        MembershipRole.ADMIN,
      );

      await this.audit.record({
        organization_id: input.organizationId,
        actor_user_id: input.actorUserId,
        action: "organization.ownership_transferred",
        resource_type: "organization",
        resource_id: input.organizationId,
        metadata: {
          from: input.actorUserId,
          to: input.newOwnerUserId,
        },
        request_id: input.requestId,
      });

      return ResponseBuilder.success(
        {
          organizationId: input.organizationId,
          ownerUserId: input.newOwnerUserId,
          previousOwnerUserId: input.actorUserId,
        },
        "Ownership transferred successfully",
      );
    } catch (error) {
      this.logger.error("Transfer organization ownership failed", error);
      return ResponseBuilder.internalError(
        "Failed to transfer organization ownership",
      );
    }
  }
}
