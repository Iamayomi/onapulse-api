import { MembershipRole, MembershipStatus } from "@/common";
import {
  OrganizationMembershipData,
  OrganizationMembershipProps,
  UpdateOrganizationMembershipData,
} from "../interface/organization-membership.interface";

/**
 * OrganizationMembership domain entity. Mirrors the persistence model in
 * `infrastructure/database/organization-membership/organization-membership.entity.ts`.
 */
export class OrganizationMembership {
  private constructor(
    private readonly props: OrganizationMembershipProps,
  ) {}

  static create(
    props: Omit<OrganizationMembershipProps, "id" | "created_at" | "updated_at">,
  ): OrganizationMembership {
    const now = new Date();
    return new OrganizationMembership({
      ...props,
      status: props.status ?? MembershipStatus.ACTIVE,
      created_at: now,
      updated_at: now,
    });
  }

  static fromPersistence(
    props: OrganizationMembershipProps,
  ): OrganizationMembership {
    return new OrganizationMembership({ ...props });
  }

  get id(): string {
    return this.props.id as string;
  }

  get organization_id(): string {
    return this.props.organization_id;
  }

  get user_id(): string {
    return this.props.user_id;
  }

  get role(): MembershipRole {
    return this.props.role;
  }

  get status(): MembershipStatus {
    return this.props.status;
  }

  get created_at(): Date {
    return this.props.created_at;
  }

  get updated_at(): Date {
    return this.props.updated_at;
  }

  get isActive(): boolean {
    return this.props.status === MembershipStatus.ACTIVE;
  }

  get isOwner(): boolean {
    return this.props.role === MembershipRole.OWNER;
  }

  update(changes: UpdateOrganizationMembershipData): OrganizationMembership {
    return new OrganizationMembership({
      ...this.props,
      ...changes,
      updated_at: new Date(),
    });
  }

  changeRole(role: MembershipRole): OrganizationMembership {
    return this.update({ role });
  }

  revoke(): OrganizationMembership {
    return this.update({ status: MembershipStatus.REVOKED });
  }

  activate(): OrganizationMembership {
    return this.update({ status: MembershipStatus.ACTIVE });
  }

  snapshot(): OrganizationMembershipProps {
    return { ...this.props };
  }

  toJSON(): OrganizationMembershipData {
    return {
      id: this.props.id as string,
      organizationId: this.props.organization_id,
      userId: this.props.user_id,
      role: this.props.role,
      status: this.props.status,
      createdAt: this.props.created_at,
      updatedAt: this.props.updated_at,
    };
  }
}
