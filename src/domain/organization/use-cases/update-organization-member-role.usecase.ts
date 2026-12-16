import { Inject, Injectable } from "@nestjs/common";
import { DataSource } from "typeorm";
import { OrganizationMembership as OrganizationMembershipEntity } from "@/infrastructure/database/organization-membership/organization-membership.entity";
import { OrganizationMembership } from "../entities/organization-membership.entity";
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
import { RecordAuditEventUseCase } from "@/domain/audit/use-cases/record-audit-event.usecase";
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
    private readonly recordAuditEvent: RecordAuditEventUseCase,
    @Inject(DataSource) private readonly dataSource: DataSource,
  ) {}

  async execute(
    input: UpdateOrganizationMemberRoleInput,
  ): Promise<IApiResponse<MembershipMutationData>> {
    this.logger.entry('Executing UpdateOrganizationMemberRoleUseCase', { organizationId: input.organizationId, actorUserId: input.actorUserId, memberUserId: input.memberUserId, role: input.role });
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

      // Atomic owner-invariant check + role change.
      const result = await this.dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(OrganizationMembershipEntity);
        const row = await repo.findOne({
          where: { organization_id: input.organizationId, user_id: input.memberUserId },
          lock: { mode: "pessimistic_write" },
        });
        if (!row || row.status !== "active") {
          return { ok: false as const, reason: "not_found" as const };
        }
        if (row.role === "owner" && input.role !== MembershipRole.OWNER) {
          const owners = await repo
            .createQueryBuilder("m")
            .setLock("pessimistic_write")
            .where("m.organization_id = :orgId", { orgId: input.organizationId })
            .andWhere("m.role = :role", { role: "owner" })
            .andWhere("m.status = :status", { status: "active" })
            .getCount();
          if (owners <= 1) {
            return { ok: false as const, reason: "last_owner" as const };
          }
        }
        row.role = input.role;
        const saved = await repo.save(row);
        return { ok: true as const, row: saved };
      });

      if (!result.ok) {
        if (result.reason === "last_owner") {
          return ResponseBuilder.error(
            createConflictError("An organization must keep at least one owner"),
          );
        }
        return ResponseBuilder.error(createNotFoundError("Membership", "userId"));
      }

      const updated = OrganizationMembership.fromPersistence({
        id: result.row.id,
        organization_id: result.row.organization_id,
        user_id: result.row.user_id,
        role: result.row.role as MembershipRole,
        status: result.row.status as any,
        created_at: result.row.created_at,
        updated_at: result.row.updated_at,
      });

      await this.recordAuditEvent.execute({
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
