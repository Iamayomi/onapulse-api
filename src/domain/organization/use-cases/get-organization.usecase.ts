import { Injectable } from "@nestjs/common";
import { IApiResponse } from "@/common/interface/response.interface";
import { StructuredLogger } from "@/common/logging/structured-logger";
import {
  ResponseBuilder,
  createNotFoundError,
  createPermissionDeniedError,
} from "@/common/responses";
import { OrganizationRepository } from "@/infrastructure/database/organization/organization.repository";
import { OrganizationMembershipRepository } from "@/infrastructure/database/organization-membership/organization-membership.repository";
import {
  GetOrganizationData,
  GetOrganizationInput,
} from "../interface/organization.interface";

/**
 * GetOrganizationUseCase
 * Returns one organization the caller can prove access to.
 *
 * Tenant isolation: access is derived from an active membership, never from the
 * organization ID alone. A caller without membership gets the same generic
 * denial whether or not the organization exists, so the response cannot be used
 * to probe other tenants.
 */
@Injectable()
export class GetOrganizationUseCase {
  private readonly logger = new StructuredLogger(GetOrganizationUseCase.name);

  constructor(
    private readonly organizationRepo: OrganizationRepository,
    private readonly membershipRepo: OrganizationMembershipRepository,
  ) {}

  async execute(
    input: GetOrganizationInput,
  ): Promise<IApiResponse<GetOrganizationData>> {
    this.logger.entry('Executing GetOrganizationUseCase', { organizationId: input.organizationId, userId: input.userId });
    try {
      const membership = await this.membershipRepo.findActiveMembershipDomain(
        input.organizationId,
        input.userId,
      );

      if (!membership) {
        return ResponseBuilder.error(
          createPermissionDeniedError(
            "You do not have access to this organization",
          ),
        );
      }

      const organization = await this.organizationRepo.findByIdDomain(
        input.organizationId,
      );
      if (!organization) {
        return ResponseBuilder.error(createNotFoundError("Organization", "id"));
      }

      return ResponseBuilder.success(
        { organization: organization.toJSON(), role: membership.role },
        "Organization retrieved successfully",
      );
    } catch (error) {
      this.logger.error("Get organization failed", error);
      return ResponseBuilder.internalError("Failed to retrieve organization");
    }
  }
}
