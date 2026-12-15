import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, Repository } from "typeorm";
import { MembershipRole, MembershipStatus } from "@/common";
import { OrganizationMembership as DomainOrganizationMembership } from "@/domain/organization/entities/organization-membership.entity";
import { TypeOrmBaseRepository } from "../base";
import { OrganizationMembership } from "./organization-membership.entity";

/**
 * Columns that may be written through this repository.
 */
export type OrganizationMembershipPatch = Partial<
  Pick<OrganizationMembership, "role" | "status">
>;

/**
 * OrganizationMembershipRepository
 * Data access for the `organization_memberships` table. This is the source of
 * truth for tenant access: no organization ID from a request is trusted unless
 * it resolves to an active membership here.
 */
@Injectable()
export class OrganizationMembershipRepository extends TypeOrmBaseRepository<OrganizationMembership> {
  constructor(
    @InjectRepository(OrganizationMembership)
    private readonly membershipRepository: Repository<OrganizationMembership>,
  ) {
    super(membershipRepository);
  }

  // ============================================
  // READS
  // ============================================

  /**
   * Find a membership by ID and return the domain entity.
   */
  async findByIdDomain(
    id: string,
  ): Promise<DomainOrganizationMembership | null> {
    const entity = await this.membershipRepository.findOne({ where: { id } });
    return entity ? this.toDomain(entity) : null;
  }

  /**
   * Find a user's membership in an organization, whatever its status.
   */
  async findMembershipDomain(
    organizationId: string,
    userId: string,
  ): Promise<DomainOrganizationMembership | null> {
    const entity = await this.membershipRepository.findOne({
      where: { organization_id: organizationId, user_id: userId },
    });
    return entity ? this.toDomain(entity) : null;
  }

  /**
   * Find a user's membership in an organization only if it is active.
   */
  async findActiveMembershipDomain(
    organizationId: string,
    userId: string,
  ): Promise<DomainOrganizationMembership | null> {
    const entity = await this.membershipRepository.findOne({
      where: {
        organization_id: organizationId,
        user_id: userId,
        status: MembershipStatus.ACTIVE,
      },
    });
    return entity ? this.toDomain(entity) : null;
  }

  /**
   * Whether the user has an active membership in the organization.
   */
  async existsActive(
    organizationId: string,
    userId: string,
  ): Promise<boolean> {
    const count = await this.membershipRepository.count({
      where: {
        organization_id: organizationId,
        user_id: userId,
        status: MembershipStatus.ACTIVE,
      },
    });
    return count > 0;
  }

  /**
   * All memberships for a user, optionally filtered by status.
   */
  async findForUser(
    userId: string,
    statuses: MembershipStatus[] = [MembershipStatus.ACTIVE],
  ): Promise<DomainOrganizationMembership[]> {
    const entities = await this.membershipRepository.find({
      where: { user_id: userId, status: In(statuses) },
      order: { created_at: "DESC" },
    });
    return entities.map(entity => this.toDomain(entity));
  }

  /**
   * Paginated membership list for an organization.
   */
  async findForOrganizationPaginated(
    organizationId: string,
    page: number,
    limit: number,
    statuses: MembershipStatus[] = [
      MembershipStatus.ACTIVE,
      MembershipStatus.INVITED,
    ],
  ): Promise<{ memberships: DomainOrganizationMembership[]; total: number }> {
    const [entities, total] = await this.membershipRepository.findAndCount({
      where: { organization_id: organizationId, status: In(statuses) },
      order: { created_at: "ASC" },
      skip: (page - 1) * limit,
      take: limit,
    });

    return {
      memberships: entities.map(entity => this.toDomain(entity)),
      total,
    };
  }

  /**
   * Count active memberships in an organization.
   */
  async countActiveMembers(organizationId: string): Promise<number> {
    return this.membershipRepository.count({
      where: {
        organization_id: organizationId,
        status: MembershipStatus.ACTIVE,
      },
    });
  }

  /**
   * Count active owners. Used to enforce "an organization always keeps at least
   * one owner" before a role change or removal.
   */
  async countActiveOwners(organizationId: string): Promise<number> {
    return this.membershipRepository.count({
      where: {
        organization_id: organizationId,
        role: MembershipRole.OWNER,
        status: MembershipStatus.ACTIVE,
      },
    });
  }

  // ============================================
  // WRITES
  // ============================================

  /**
   * Persist a domain membership. Matches on id first, then on the natural key
   * `(organization_id, user_id)`, so re-inviting an existing member updates the
   * existing row instead of violating the unique constraint.
   */
  async save(
    membership: DomainOrganizationMembership,
  ): Promise<DomainOrganizationMembership> {
    const props = membership.snapshot();
    const patch = this.toPersistence(membership);

    let entity: OrganizationMembership | null = null;
    if (props.id) {
      entity = await this.membershipRepository.findOne({
        where: { id: props.id },
      });
    }
    if (!entity) {
      entity = await this.membershipRepository.findOne({
        where: {
          organization_id: props.organization_id,
          user_id: props.user_id,
        },
      });
    }

    if (entity) {
      Object.assign(entity, patch);
    } else {
      entity = this.membershipRepository.create({
        organization_id: props.organization_id,
        user_id: props.user_id,
        ...patch,
      });
    }

    const saved = await this.membershipRepository.save(entity);
    return this.toDomain(saved);
  }

  /**
   * Update the role held by a member.
   */
  async updateRole(
    organizationId: string,
    userId: string,
    role: MembershipRole,
  ): Promise<DomainOrganizationMembership | null> {
    await this.membershipRepository.update(
      { organization_id: organizationId, user_id: userId },
      { role },
    );
    return this.findMembershipDomain(organizationId, userId);
  }

  /**
   * Update the membership status (activate, invite, revoke).
   */
  async updateStatus(
    organizationId: string,
    userId: string,
    status: MembershipStatus,
  ): Promise<DomainOrganizationMembership | null> {
    await this.membershipRepository.update(
      { organization_id: organizationId, user_id: userId },
      { status },
    );
    return this.findMembershipDomain(organizationId, userId);
  }

  /**
   * Permanently remove a membership row.
   */
  async remove(organizationId: string, userId: string): Promise<void> {
    await this.membershipRepository.delete({
      organization_id: organizationId,
      user_id: userId,
    });
  }

  // ============================================
  // MAPPING
  // ============================================

  toPersistence(
    domain: DomainOrganizationMembership,
  ): OrganizationMembershipPatch {
    const props = domain.snapshot();
    return {
      role: props.role,
      status: props.status,
    };
  }

  toDomain(entity: OrganizationMembership): DomainOrganizationMembership {
    return DomainOrganizationMembership.fromPersistence({
      id: entity.id,
      organization_id: entity.organization_id,
      user_id: entity.user_id,
      role: entity.role,
      status: entity.status,
      created_at: entity.created_at,
      updated_at: entity.updated_at,
    });
  }
}
