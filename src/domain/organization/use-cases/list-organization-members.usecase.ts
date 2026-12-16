import { Injectable } from "@nestjs/common";
import { IApiResponse } from "@/common/interface/response.interface";
import { StructuredLogger } from "@/common/logging/structured-logger";
import {
  ResponseBuilder,
  createPermissionDeniedError,
} from "@/common/responses";
import { OrganizationMembershipRepository } from "@/infrastructure/database/organization-membership/organization-membership.repository";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import {
  ListOrganizationMembersData,
  ListOrganizationMembersInput,
} from "../interface/organization-membership.interface";
import { OrganizationPolicy } from "../policies/organization.policy";

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

/**
 * ListOrganizationMembersUseCase
 * Lists the members of an organization the caller belongs to, joining each
 * membership with the account it points at.
 */
@Injectable()
export class ListOrganizationMembersUseCase {
  private readonly logger = new StructuredLogger(
    ListOrganizationMembersUseCase.name,
  );

  constructor(
    private readonly membershipRepo: OrganizationMembershipRepository,
    private readonly userRepo: UserRepository,
    private readonly policy: OrganizationPolicy,
  ) {}

  async execute(
    input: ListOrganizationMembersInput,
  ): Promise<IApiResponse<ListOrganizationMembersData>> {
    this.logger.entry('Executing ListOrganizationMembersUseCase', { organizationId: input.organizationId, userId: input.userId, page: input.page, limit: input.limit });
    try {
      const membership = await this.membershipRepo.findActiveMembershipDomain(
        input.organizationId,
        input.userId,
      );

      if (!membership || !this.policy.canListMembers(membership.role)) {
        return ResponseBuilder.error(
          createPermissionDeniedError(
            "You do not have access to this organization",
          ),
        );
      }

      const page = Math.max(1, input.page ?? 1);
      const limit = Math.min(
        MAX_PAGE_SIZE,
        Math.max(1, input.limit ?? DEFAULT_PAGE_SIZE),
      );

      const { memberships, total } =
        await this.membershipRepo.findForOrganizationPaginated(
          input.organizationId,
          page,
          limit,
        );

      const users = await this.userRepo.findByIdsDomainWithDeleted(
        memberships.map(item => item.user_id),
      );
      const usersById = new Map(users.map(user => [user.id, user]));

      const totalPages = Math.ceil(total / limit);

      return ResponseBuilder.success(
        {
          members: memberships.map(item => ({
            userId: item.user_id,
            email: usersById.get(item.user_id)?.email ?? "",
            role: item.role,
            status: item.status,
            joinedAt: item.created_at,
          })),
          pagination: {
            page,
            limit,
            total,
            totalPages,
            hasNext: page < totalPages,
            hasPrevious: page > 1,
          },
        },
        "Organization members retrieved successfully",
      );
    } catch (error) {
      this.logger.error("List organization members failed", error);
      return ResponseBuilder.internalError(
        "Failed to retrieve organization members",
      );
    }
  }
}
