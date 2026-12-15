import { Injectable } from "@nestjs/common";
import {
  MembershipRole,
  MembershipStatus,
  OrganizationStatus,
} from "@/common";
import { IApiResponse } from "@/common/interface/response.interface";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { ResponseBuilder, createRequiredError } from "@/common/responses";
import { SlugUtil } from "@/common/utils/slug.util";
import { RecordAuditEventService } from "@/domain/audit/record-audit-event.service";
import { OrganizationRepository } from "@/infrastructure/database/organization/organization.repository";
import { OrganizationMembershipRepository } from "@/infrastructure/database/organization-membership/organization-membership.repository";
import { Organization } from "../entities/organization.entity";
import { OrganizationMembership } from "../entities/organization-membership.entity";
import {
  CreateOrganizationData,
  CreateOrganizationInput,
} from "../interface/organization.interface";

/**
 * CreateOrganizationUseCase
 * Creates a workspace and makes the caller its first owner.
 *
 * If the membership cannot be written, the freshly created organization is
 * removed again so no ownerless workspace is left behind.
 */
@Injectable()
export class CreateOrganizationUseCase {
  private readonly logger = new StructuredLogger(CreateOrganizationUseCase.name);

  constructor(
    private readonly organizationRepo: OrganizationRepository,
    private readonly membershipRepo: OrganizationMembershipRepository,
    private readonly audit: RecordAuditEventService,
    private readonly slugUtil: SlugUtil,
  ) {}

  async execute(
    input: CreateOrganizationInput,
  ): Promise<IApiResponse<CreateOrganizationData>> {
    try {
      const name = input.name?.trim();
      if (!name) {
        return ResponseBuilder.error(createRequiredError("name"));
      }

      const slug = await this.slugUtil.uniqueSlug(
        input.slug?.trim() || name,
        candidate => this.organizationRepo.existsBySlug(candidate),
      );

      const organization = await this.organizationRepo.save(
        Organization.create({
          name,
          slug,
          status: OrganizationStatus.ACTIVE,
        }),
      );

      let membership: OrganizationMembership;
      try {
        membership = await this.membershipRepo.save(
          OrganizationMembership.create({
            organization_id: organization.id,
            user_id: input.userId,
            role: MembershipRole.OWNER,
            status: MembershipStatus.ACTIVE,
          }),
        );
      } catch (membershipError) {
        await this.organizationRepo.hardDeleteDomain(organization.id);
        throw membershipError;
      }

      await this.audit.record({
        organization_id: organization.id,
        actor_user_id: input.userId,
        action: "organization.created",
        resource_type: "organization",
        resource_id: organization.id,
        metadata: { name, slug },
        request_id: input.requestId,
      });

      this.logger.info("Organization created", {
        organizationId: organization.id,
        userId: input.userId,
      });

      return ResponseBuilder.success(
        { organization: organization.toJSON(), role: membership.role },
        "Organization created successfully",
        201,
      );
    } catch (error) {
      this.logger.error("Create organization failed", error);
      return ResponseBuilder.internalError("Failed to create organization");
    }
  }
}
