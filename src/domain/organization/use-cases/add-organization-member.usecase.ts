import { Injectable } from "@nestjs/common";
import { MembershipRole, MembershipStatus } from "@/common";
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
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { OrganizationMembership } from "../entities/organization-membership.entity";
import {
  MembershipMutationData,
} from "../interface/organization-membership.interface";
import { AddOrganizationMemberInput } from "../interface/organization.interface";
import { OrganizationPolicy } from "../policies/organization.policy";

/**
 * AddOrganizationMemberUseCase
 * Adds an existing account to an organization with a role.
 *
 * The target account must already exist: the invitation-by-email flow is not
 * implemented yet, so an INVITED membership has no delivery mechanism. The
 * membership is therefore created ACTIVE, and re-adding a previously revoked
 * member reactivates the existing row.
 */
@Injectable()
export class AddOrganizationMemberUseCase {
  private readonly logger = new StructuredLogger(
    AddOrganizationMemberUseCase.name,
  );

  constructor(
    private readonly membershipRepo: OrganizationMembershipRepository,
    private readonly userRepo: UserRepository,
    private readonly policy: OrganizationPolicy,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(
    input: AddOrganizationMemberInput,
  ): Promise<IApiResponse<MembershipMutationData>> {
    this.logger.entry('Executing AddOrganizationMemberUseCase', { organizationId: input.organizationId, actorUserId: input.actorUserId, role: input.role });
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

      if (
        input.role === MembershipRole.OWNER &&
        !this.policy.canGrantOwnership(actor.role)
      ) {
        return ResponseBuilder.error(
          createPermissionDeniedError("Only an owner can grant ownership"),
        );
      }

      const email = input.email?.trim().toLowerCase();
      if (!email) {
        return ResponseBuilder.error(createInvalidError("email", "Email is required"));
      }

      const user = await this.userRepo.findByEmail(email);
      if (!user) {
        return ResponseBuilder.error(
          createNotFoundError(
            "User",
            "email",
            "No account found for that email address",
          ),
        );
      }

      if (user.id === input.actorUserId) {
        return ResponseBuilder.error(
          createConflictError("You are already a member of this organization"),
        );
      }

      const existing = await this.membershipRepo.findMembershipDomain(
        input.organizationId,
        user.id,
      );

      if (existing?.isActive) {
        return ResponseBuilder.error(
          createConflictError("This user is already a member"),
        );
      }

      const membership = existing
        ? await this.membershipRepo.save(
            existing.activate().changeRole(input.role),
          )
        : await this.membershipRepo.save(
            OrganizationMembership.create({
              organization_id: input.organizationId,
              user_id: user.id,
              role: input.role,
              status: MembershipStatus.ACTIVE,
            }),
          );

      await this.recordAuditEvent.execute({
        organization_id: input.organizationId,
        actor_user_id: input.actorUserId,
        action: "membership.added",
        resource_type: "organization_membership",
        resource_id: user.id,
        metadata: { memberUserId: user.id, role: membership.role },
        request_id: input.requestId,
      });

      return ResponseBuilder.success(
        { membership: membership.toJSON() },
        "Member added successfully",
        201,
      );
    } catch (error) {
      this.logger.error("Add organization member failed", error);
      return ResponseBuilder.internalError("Failed to add organization member");
    }
  }
}
