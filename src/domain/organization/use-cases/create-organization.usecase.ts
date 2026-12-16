import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MembershipRole, MembershipStatus, OrganizationStatus } from '@/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { ResponseBuilder, createInvalidError } from '@/common/responses';
import { SlugUtil } from '@/common/utils/slug.util';
import { RecordAuditEventUseCase } from '@/domain/audit/use-cases/record-audit-event.usecase';
import { OrganizationRepository } from '@/infrastructure/database/organization/organization.repository';
import { OrganizationMembershipRepository } from '@/infrastructure/database/organization-membership/organization-membership.repository';
import { Organization as OrganizationEntity } from '@/infrastructure/database/organization/organization.entity';
import { OrganizationMembership as OrganizationMembershipEntity } from '@/infrastructure/database/organization-membership/organization-membership.entity';
import { Organization } from '../entities/organization.entity';
import { OrganizationMembership } from '../entities/organization-membership.entity';
import {
  CreateOrganizationData,
  CreateOrganizationInput,
} from '../interface/organization.interface';

/**
 * CreateOrganizationUseCase
 * Creates a workspace and makes the caller its first owner.
 *
 * If the membership cannot be written, the freshly created organization is
 * removed again so no ownerless workspace is left behind.
 */
@Injectable()
export class CreateOrganizationUseCase {
  private readonly logger = new StructuredLogger(
    CreateOrganizationUseCase.name,
  );

  constructor(
    private readonly organizationRepo: OrganizationRepository,
    private readonly membershipRepo: OrganizationMembershipRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
    private readonly slugUtil: SlugUtil,
    @Inject(DataSource) private readonly dataSource: DataSource,
  ) {}

  async execute(
    input: CreateOrganizationInput,
  ): Promise<IApiResponse<CreateOrganizationData>> {
    this.logger.entry('Executing CreateOrganizationUseCase', { userId: input.userId });
    try {
      const name = input.name?.trim();
      if (!name) {
        return ResponseBuilder.error(
          createInvalidError('name', 'Name is required'),
        );
      }

      const slug = await this.slugUtil.uniqueSlug(
        input.slug?.trim() || name,
        (candidate) => this.organizationRepo.existsBySlug(candidate),
      );

      // Atomic: org + owner membership must be created together or not at all.
      const { organization, membership } = await this.dataSource.transaction(
        async (manager) => {
          const orgRepo = manager.getRepository(OrganizationEntity);
          const memRepo = manager.getRepository(OrganizationMembershipEntity);

          const orgEntity = orgRepo.create({
            name,
            slug,
            status: OrganizationStatus.ACTIVE,
          });
          const savedOrg = await orgRepo.save(orgEntity);

          const memEntity = memRepo.create({
            organization_id: savedOrg.id,
            user_id: input.userId,
            role: MembershipRole.OWNER,
            status: MembershipStatus.ACTIVE,
          });
          const savedMem = await memRepo.save(memEntity);

          return {
            organization: Organization.fromPersistence({
              id: savedOrg.id,
              name: savedOrg.name,
              slug: savedOrg.slug,
              status: savedOrg.status,
              created_at: savedOrg.created_at,
              updated_at: savedOrg.updated_at,
            }),
            membership: OrganizationMembership.fromPersistence({
              id: savedMem.id,
              organization_id: savedMem.organization_id,
              user_id: savedMem.user_id,
              role: savedMem.role,
              status: savedMem.status,
              created_at: savedMem.created_at,
              updated_at: savedMem.updated_at,
            }),
          };
        },
      );

      await this.recordAuditEvent.execute({
        organization_id: organization.id,
        actor_user_id: input.userId,
        action: 'organization.created',
        resource_type: 'organization',
        resource_id: organization.id,
        metadata: { name, slug },
        request_id: input.requestId,
      });

      this.logger.info('Organization created', {
        organizationId: organization.id,
        userId: input.userId,
      });

      return ResponseBuilder.success(
        { organization: organization.toJSON(), role: membership.role },
        'Organization created successfully',
        201,
      );
    } catch (error) {
      this.logger.error('Create organization failed', error);
      return ResponseBuilder.internalError('Failed to create organization');
    }
  }
}
