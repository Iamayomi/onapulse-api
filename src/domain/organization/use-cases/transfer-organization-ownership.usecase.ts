import { Inject, Injectable } from "@nestjs/common";
import { DataSource } from "typeorm";
import { OrganizationMembership as OrganizationMembershipEntity } from "@/infrastructure/database/organization-membership/organization-membership.entity";
import { MembershipRole } from "@/common";
import { IApiResponse } from "@/common/interface/response.interface";
import { StructuredLogger } from "@/common/logging/structured-logger";
import {
  ResponseBuilder,
  createConflictError,
  createNotFoundError,
  createPermissionDeniedError,
} from "@/common/responses";
import { RecordAuditEventUseCase } from "@/domain/audit/use-cases/record-audit-event.usecase";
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
    private readonly recordAuditEvent: RecordAuditEventUseCase,
    @Inject(DataSource) private readonly dataSource: DataSource,
  ) {}

  async execute(
    input: TransferOrganizationOwnershipInput,
  ): Promise<IApiResponse<TransferOrganizationOwnershipData>> {
    this.logger.entry('Executing TransferOrganizationOwnershipUseCase', { organizationId: input.organizationId, actorUserId: input.actorUserId, newOwnerUserId: input.newOwnerUserId });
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

      // Atomic transfer: promote target then demote current owner in one tx.
      const transferred = await this.dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(OrganizationMembershipEntity);
        const targetRow = await repo.findOne({
          where: { organization_id: input.organizationId, user_id: input.newOwnerUserId },
          lock: { mode: "pessimistic_write" },
        });
        const actorRow = await repo.findOne({
          where: { organization_id: input.organizationId, user_id: input.actorUserId },
          lock: { mode: "pessimistic_write" },
        });
        if (!targetRow || targetRow.status !== "active" || !actorRow || actorRow.status !== "active" || actorRow.role !== "owner") {
          return { ok: false as const };
        }
        targetRow.role = MembershipRole.OWNER;
        actorRow.role = MembershipRole.ADMIN;
        await repo.save(targetRow);
        await repo.save(actorRow);
        return { ok: true as const };
      });

      if (!transferred.ok) {
        return ResponseBuilder.error(
          createConflictError("Ownership transfer could not be completed"),
        );
      }

      await this.recordAuditEvent.execute({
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
