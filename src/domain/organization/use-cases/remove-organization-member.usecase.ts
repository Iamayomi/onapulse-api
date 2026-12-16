import { Inject, Injectable } from "@nestjs/common";
import { DataSource } from "typeorm";
import { OrganizationMembership as OrganizationMembershipEntity } from "@/infrastructure/database/organization-membership/organization-membership.entity";
import { MembershipStatus } from "@/common";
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
    private readonly recordAuditEvent: RecordAuditEventUseCase,
    @Inject(DataSource) private readonly dataSource: DataSource,
  ) {}

  async execute(input: RemoveOrganizationMemberInput): Promise<IApiResponse> {
    this.logger.entry('Executing RemoveOrganizationMemberUseCase', { organizationId: input.organizationId, actorUserId: input.actorUserId, memberUserId: input.memberUserId });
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

      if (target.isOwner && !this.policy.canGrantOwnership(actor.role)) {
        return ResponseBuilder.error(
          createPermissionDeniedError("Only an owner can remove an owner"),
        );
      }

      // Enforce owner invariant atomically: lock active-owner rows for this org.
      const removed = await this.dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(OrganizationMembershipEntity);
        const row = await repo.findOne({
          where: {
            organization_id: input.organizationId,
            user_id: input.memberUserId,
          },
          lock: { mode: "pessimistic_write" },
        });
        if (!row || row.status !== MembershipStatus.ACTIVE) {
          return { ok: false as const, reason: "not_found" as const };
        }
        if (row.role === "owner") {
          const owners = await repo
            .createQueryBuilder("m")
            .setLock("pessimistic_write")
            .where("m.organization_id = :orgId", { orgId: input.organizationId })
            .andWhere("m.role = :role", { role: "owner" })
            .andWhere("m.status = :status", { status: MembershipStatus.ACTIVE })
            .getCount();
          if (owners <= 1) {
            return { ok: false as const, reason: "last_owner" as const };
          }
        }
        row.status = MembershipStatus.REVOKED;
        await repo.save(row);
        return { ok: true as const };
      });

      if (!removed.ok) {
        if (removed.reason === "last_owner") {
          return ResponseBuilder.error(
            createConflictError("An organization must keep at least one owner"),
          );
        }
        return ResponseBuilder.error(createNotFoundError("Membership", "userId"));
      }

      await this.recordAuditEvent.execute({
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
