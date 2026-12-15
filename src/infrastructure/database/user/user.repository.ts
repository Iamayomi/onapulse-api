/**
 * =====================================================================================================
 * USER REPOSITORY - DATA ACCESS LAYER FOR USERS
 * =====================================================================================================
 *
 * @fileoverview Repository for the `users` table. Every query and write here is
 * limited to the columns declared in `user.entity.ts`, so the repository and the
 * persistence model cannot drift apart.
 *
 * =====================================================================================================
 */

import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, Repository } from "typeorm";
import { UserStatus, UserRole } from "@/common";
import { User as DomainUser } from "@/domain/user/entities/user.entity";
import { UserListItem } from "@/domain/user/interface/user.interface";
import { TypeOrmBaseRepository } from "../base";
import { User } from "./user.entity";

/**
 * Columns that may be written through this repository. Anything outside this
 * list is owned by the database (id, created_at, updated_at, deleted_at).
 */
export type UserPatch = Partial<
  Pick<
    User,
    | "email"
    | "password_hash"
    | "roles"
    | "email_verified"
    | "phone_verified"
    | "status"
    | "temp_password"
    | "last_login_at"
    | "avatar_url"
  >
>;

export interface UserListFilters {
  email?: string;
  status?: string;
  includeDeleted?: boolean;
}

export interface UserStatistics {
  totalUsers: number;
  activeUsers: number;
  pendingUsers: number;
  suspendedUsers: number;
}

@Injectable()
export class UserRepository extends TypeOrmBaseRepository<User> {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {
    super(userRepository);
  }

  // ============================================
  // READS
  // ============================================

  /**
   * Find a user by ID and return the domain entity.
   */
  async findByIdDomain(id: string): Promise<DomainUser | null> {
    const entity = await this.userRepository.findOne({ where: { id } });
    return entity ? this.toDomain(entity) : null;
  }

  /**
   * Find a user by ID including soft-deleted rows.
   */
  async findByIdDomainWithDeleted(id: string): Promise<DomainUser | null> {
    const entity = await this.userRepository.findOne({
      where: { id },
      withDeleted: true,
    });
    return entity ? this.toDomain(entity) : null;
  }

  /**
   * Find multiple users by ID and return domain entities.
   */
  async findByIdsDomain(ids: string[]): Promise<DomainUser[]> {
    if (ids.length === 0) return [];
    const entities = await this.userRepository.find({ where: { id: In(ids) } });
    return entities.map(entity => this.toDomain(entity));
  }

  /**
   * Find multiple users by ID, including soft-deleted rows, and return domain
   * entities. Used where a membership must still resolve to an account.
   */
  async findByIdsDomainWithDeleted(ids: string[]): Promise<DomainUser[]> {
    if (ids.length === 0) return [];
    const entities = await this.userRepository.find({
      where: { id: In(ids) },
      withDeleted: true,
    });
    return entities.map(entity => this.toDomain(entity));
  }

  /**
   * Find a user by email and return the domain entity.
   */
  async findByEmail(email: string): Promise<DomainUser | null> {
    const entity = await this.userRepository.findOne({ where: { email } });
    return entity ? this.toDomain(entity) : null;
  }

  /**
   * Check whether an email is already registered.
   */
  async existsByEmail(email: string): Promise<boolean> {
    return this.userRepository.exists({ where: { email } });
  }

  /**
   * Case-insensitive substring search over active users, newest first.
   * Used by admins to find an account by email.
   */
  async searchByEmail(
    query: string,
    limit: number,
    excludeUserId?: string,
  ): Promise<DomainUser[]> {
    const qb = this.userRepository
      .createQueryBuilder("u")
      .where("u.email ILIKE :query", { query: `%${query}%` })
      .andWhere("u.status = :status", { status: UserStatus.ACTIVE })
      .orderBy("u.created_at", "DESC");

    if (excludeUserId) {
      qb.andWhere("u.id != :excludeUserId", { excludeUserId });
    }

    const entities = await qb.take(Math.max(1, limit)).getMany();
    return entities.map(entity => this.toDomain(entity));
  }

  /**
   * Find active users, newest first.
   */
  async findActiveUsers(): Promise<DomainUser[]> {
    return this.findByStatus(UserStatus.ACTIVE);
  }

  /**
   * Find users by status, newest first.
   */
  async findByStatus(status: UserStatus): Promise<DomainUser[]> {
    const entities = await this.userRepository.find({
      where: { status },
      order: { created_at: "DESC" },
    });
    return entities.map(entity => this.toDomain(entity));
  }

  /**
   * Counts used by the admin user overview.
   */
  async getUserStatistics(): Promise<UserStatistics> {
    const [totalUsers, activeUsers, pendingUsers, suspendedUsers] =
      await Promise.all([
        this.count(),
        this.count({ status: UserStatus.ACTIVE }),
        this.count({ status: UserStatus.PENDING_VERIFICATION }),
        this.count({ status: UserStatus.SUSPENDED }),
      ]);

    return { totalUsers, activeUsers, pendingUsers, suspendedUsers };
  }

  /**
   * Paginate users with optional email/status filters. Returns a projection
   * limited to the columns the admin list needs.
   */
  async findAllPaginated(
    filters: UserListFilters,
    page: number,
    limit: number,
  ): Promise<{ users: UserListItem[]; total: number }> {
    const qb = this.userRepository
      .createQueryBuilder("u")
      .select("u.id", "id")
      .addSelect("u.email", "email")
      .addSelect("u.status", "status")
      .addSelect("u.roles", "roles")
      .addSelect("u.email_verified", "email_verified")
      .addSelect("u.deleted_at", "deleted_at")
      .addSelect("u.created_at", "created_at");

    if (filters.includeDeleted) {
      qb.withDeleted();
    }
    if (filters.email) {
      qb.andWhere("u.email = :email", { email: filters.email });
    }
    if (filters.status) {
      qb.andWhere("u.status = :status", { status: filters.status });
    }

    const total = await qb.clone().getCount();
    const users = await qb
      .clone()
      .orderBy("u.created_at", "DESC")
      .offset((page - 1) * limit)
      .limit(limit)
      .getRawMany();

    return {
      users: users.map(row => ({
        ...row,
        roles: this.normalizeRoles(row.roles),
      })),
      total,
    };
  }

  /**
   * Check whether a user holds any of the given roles.
   * `roles` is a `simple-array` column, stored as comma-separated text.
   */
  async hasAnyRole(id: string, allowedRoles: UserRole[]): Promise<boolean> {
    const row = await this.userRepository
      .createQueryBuilder("user")
      .select("user.roles", "roles")
      .where("user.id = :id", { id })
      .getRawOne<{ roles: string | null }>();
    if (!row) return false;
    const roles = this.normalizeRoles(row.roles);
    return roles.some(role => allowedRoles.includes(role as UserRole));
  }

  // ============================================
  // WRITES
  // ============================================

  /**
   * Create a new user and return the stored domain entity.
   */
  async createDomain(user: DomainUser): Promise<DomainUser> {
    const entity = this.userRepository.create(this.toPersistence(user));
    const saved = await this.userRepository.save(entity);
    return this.toDomain(saved);
  }

  /**
   * Persist a domain user, then return the stored state.
   */
  async save(user: DomainUser): Promise<DomainUser> {
    const props = user.snapshot();
    const entity = await this.userRepository.findOne({
      where: { id: props.id },
    });
    if (!entity) throw new Error("User not found");
    Object.assign(entity, this.toPersistence(user));
    const saved = await this.userRepository.save(entity);
    return this.toDomain(saved);
  }

  /**
   * Update the user's status.
   */
  async updateStatus(
    id: string,
    status: UserStatus,
  ): Promise<DomainUser | null> {
    await this.userRepository.update(id, { status });
    return this.findByIdDomain(id);
  }

  /**
   * Mark the user as having logged in now.
   */
  async updateLastLogin(id: string): Promise<void> {
    await this.userRepository.update(id, { last_login_at: new Date() });
  }

  /**
   * Soft-delete a user (sets deleted_at).
   */
  async deleteDomain(id: string): Promise<void> {
    await this.userRepository.softDelete(id);
  }

  /**
   * Permanently delete a user. Related rows are removed or nulled according to
   * their FK ON DELETE rules.
   */
  async hardDeleteDomain(id: string): Promise<void> {
    await this.userRepository.delete({ id });
  }

  /**
   * Restore a soft-deleted user by clearing deleted_at.
   */
  async restoreDomain(id: string): Promise<void> {
    await this.userRepository.restore({ id });
  }

  // ============================================
  // MAPPING
  // ============================================

  toPersistence(domain: DomainUser): UserPatch {
    const props = domain.snapshot();
    return {
      email: props.email,
      password_hash: props.password_hash,
      roles: props.roles,
      email_verified: props.email_verified,
      phone_verified: props.phone_verified,
      status: props.status,
      temp_password: props.temp_password,
      last_login_at: props.last_login_at,
      avatar_url: props.avatar_url,
    };
  }

  toDomain(entity: User): DomainUser {
    return DomainUser.fromPersistence({
      id: entity.id,
      email: entity.email,
      password_hash: entity.password_hash,
      roles: entity.roles || [UserRole.USER],
      email_verified: entity.email_verified,
      phone_verified: entity.phone_verified,
      status: entity.status,
      temp_password: entity.temp_password,
      last_login_at: entity.last_login_at,
      avatar_url: entity.avatar_url,
      created_at: entity.created_at,
      updated_at: entity.updated_at,
    });
  }

  /**
   * Normalize roles read from a raw query. `simple-array` columns are stored as
   * comma-separated text, so getRawMany returns a string (or a PostgreSQL array
   * literal) rather than a JS array.
   */
  private normalizeRoles(value: unknown): string[] {
    if (Array.isArray(value)) {
      return value.filter(Boolean);
    }
    if (typeof value === "string") {
      const inner = value.trim().replace(/^\{|\}$/g, "");
      return inner
        .split(",")
        .map(role => role.trim())
        .filter(Boolean);
    }
    return [];
  }
}
