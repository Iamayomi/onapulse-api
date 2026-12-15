import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, Repository } from "typeorm";
import {
  MembershipRole,
  MembershipStatus,
  OrganizationStatus,
} from "@/common";
import { Organization as DomainOrganization } from "@/domain/organization/entities/organization.entity";
import {
  OrganizationListFilters,
  OrganizationStatistics,
} from "@/domain/organization/interface/organization.repository.interface";
import { OrganizationListItem } from "@/domain/organization/interface/organization.interface";
import { TypeOrmBaseRepository } from "../base";
import { Organization } from "./organization.entity";
import { OrganizationMembership } from "../organization-membership/organization-membership.entity";

/**
 * Columns that may be written through this repository. Anything outside this
 * list is owned by the database (id, created_at, updated_at, deleted_at).
 */
export type OrganizationPatch = Partial<
  Pick<Organization, "name" | "slug" | "status">
>;

/**
 * OrganizationRepository
 * Data access for the `organizations` table. Tenant isolation is enforced above
 * this layer: every lookup is paired with an active membership check.
 */
@Injectable()
export class OrganizationRepository extends TypeOrmBaseRepository<Organization> {
  constructor(
    @InjectRepository(Organization)
    private readonly organizationRepository: Repository<Organization>,
  ) {
    super(organizationRepository);
  }

  // ============================================
  // READS
  // ============================================

  /**
   * Find an organization by ID and return the domain entity.
   */
  async findByIdDomain(id: string): Promise<DomainOrganization | null> {
    const entity = await this.organizationRepository.findOne({
      where: { id },
    });
    return entity ? this.toDomain(entity) : null;
  }

  /**
   * Find an organization by ID including soft-deleted rows.
   */
  async findByIdDomainWithDeleted(
    id: string,
  ): Promise<DomainOrganization | null> {
    const entity = await this.organizationRepository.findOne({
      where: { id },
      withDeleted: true,
    });
    return entity ? this.toDomain(entity) : null;
  }

  /**
   * Find multiple organizations by ID and return domain entities.
   */
  async findByIdsDomain(ids: string[]): Promise<DomainOrganization[]> {
    if (ids.length === 0) return [];
    const entities = await this.organizationRepository.find({
      where: { id: In(ids) },
    });
    return entities.map(entity => this.toDomain(entity));
  }

  /**
   * Find an organization by its unique slug.
   */
  async findBySlug(slug: string): Promise<DomainOrganization | null> {
    const entity = await this.organizationRepository.findOne({
      where: { slug },
    });
    return entity ? this.toDomain(entity) : null;
  }

  /**
   * Check whether a slug is already taken. Includes soft-deleted rows so a slug
   * is never reused by a different tenant.
   */
  async existsBySlug(slug: string): Promise<boolean> {
    const count = await this.organizationRepository.count({
      where: { slug },
      withDeleted: true,
    });
    return count > 0;
  }

  /**
   * Organizations a user belongs to, with the role held in each. Only active
   * memberships and non-deleted organizations are returned.
   */
  async findForUser(
    userId: string,
  ): Promise<
    Array<{ organization: DomainOrganization; role: MembershipRole }>
  > {
    const rows = await this.organizationRepository
      .createQueryBuilder("o")
      .select("o.id", "id")
      .addSelect("o.name", "name")
      .addSelect("o.slug", "slug")
      .addSelect("o.status", "status")
      .addSelect("o.created_at", "created_at")
      .addSelect("o.updated_at", "updated_at")
      .addSelect("m.role", "role")
      .innerJoin(
        OrganizationMembership,
        "m",
        "m.organization_id = o.id AND m.status = :membershipStatus",
        { membershipStatus: MembershipStatus.ACTIVE },
      )
      .where("m.user_id = :userId", { userId })
      .orderBy("o.created_at", "DESC")
      .getRawMany<{
        id: string;
        name: string;
        slug: string;
        status: OrganizationStatus;
        created_at: Date;
        updated_at: Date;
        role: MembershipRole;
      }>();

    return rows.map(row => ({
      organization: DomainOrganization.fromPersistence({
        id: row.id,
        name: row.name,
        slug: row.slug,
        status: row.status,
        created_at: row.created_at,
        updated_at: row.updated_at,
      }),
      role: row.role,
    }));
  }

  /**
   * Counts used by the platform operator overview.
   */
  async getOrganizationStatistics(): Promise<OrganizationStatistics> {
    const [totalOrganizations, activeOrganizations, suspendedOrganizations] =
      await Promise.all([
        this.count(),
        this.count({ status: OrganizationStatus.ACTIVE }),
        this.count({ status: OrganizationStatus.SUSPENDED }),
      ]);

    return { totalOrganizations, activeOrganizations, suspendedOrganizations };
  }

  /**
   * Paginate organizations with optional name/slug search and status filter.
   */
  async findAllPaginated(
    filters: OrganizationListFilters,
    page: number,
    limit: number,
  ): Promise<{ organizations: OrganizationListItem[]; total: number }> {
    const qb = this.organizationRepository
      .createQueryBuilder("o")
      .select("o.id", "id")
      .addSelect("o.name", "name")
      .addSelect("o.slug", "slug")
      .addSelect("o.status", "status")
      .addSelect("o.created_at", "created_at")
      .addSelect("o.deleted_at", "deleted_at");

    if (filters.includeDeleted) {
      qb.withDeleted();
    }
    if (filters.status) {
      qb.andWhere("o.status = :status", { status: filters.status });
    }
    if (filters.search) {
      qb.andWhere("(o.name ILIKE :search OR o.slug ILIKE :search)", {
        search: `%${filters.search}%`,
      });
    }

    const total = await qb.clone().getCount();
    const organizations = await qb
      .clone()
      .orderBy("o.created_at", "DESC")
      .offset((page - 1) * limit)
      .limit(limit)
      .getRawMany<OrganizationListItem>();

    return { organizations, total };
  }

  // ============================================
  // WRITES
  // ============================================

  /**
   * Persist a domain organization. Creates the row when it has no id yet,
   * updates it otherwise.
   */
  async save(organization: DomainOrganization): Promise<DomainOrganization> {
    const props = organization.snapshot();
    const patch = this.toPersistence(organization);

    let entity: Organization | null = null;
    if (props.id) {
      entity = await this.organizationRepository.findOne({
        where: { id: props.id },
      });
    }

    if (entity) {
      Object.assign(entity, patch);
    } else {
      entity = this.organizationRepository.create(patch);
    }

    const saved = await this.organizationRepository.save(entity);
    return this.toDomain(saved);
  }

  /**
   * Update the organization's lifecycle status.
   */
  async updateStatus(
    id: string,
    status: OrganizationStatus,
  ): Promise<DomainOrganization | null> {
    await this.organizationRepository.update(id, { status });
    return this.findByIdDomain(id);
  }

  /**
   * Soft-delete an organization (sets deleted_at).
   */
  async deleteDomain(id: string): Promise<void> {
    await this.organizationRepository.softDelete(id);
  }

  /**
   * Permanently delete an organization. Memberships and audit history follow
   * their FK ON DELETE rules.
   */
  async hardDeleteDomain(id: string): Promise<void> {
    await this.organizationRepository.delete({ id });
  }

  /**
   * Restore a soft-deleted organization by clearing deleted_at.
   */
  async restoreDomain(id: string): Promise<void> {
    await this.organizationRepository.restore({ id });
  }

  // ============================================
  // MAPPING
  // ============================================

  toPersistence(domain: DomainOrganization): OrganizationPatch {
    const props = domain.snapshot();
    return {
      name: props.name,
      slug: props.slug,
      status: props.status,
    };
  }

  toDomain(entity: Organization): DomainOrganization {
    return DomainOrganization.fromPersistence({
      id: entity.id,
      name: entity.name,
      slug: entity.slug,
      status: entity.status,
      created_at: entity.created_at,
      updated_at: entity.updated_at,
    });
  }
}
