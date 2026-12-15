import {
  Entity,
  Column,
  Index,
  ManyToOne,
  JoinColumn,
  Unique,
} from "typeorm";
import { Collections, MembershipRole, MembershipStatus } from "@/common";
import { BaseEntity } from "../base";
import { Organization } from "../organization/organization.entity";
import { User } from "../user/user.entity";

/**
 * OrganizationMembership — the join between a user and an organization, plus
 * that user's role inside it. A user can belong to many organizations with a
 * different role in each.
 *
 * The pair `(organization_id, user_id)` is unique, so membership is explicit and
 * there is at most one role per user per organization.
 */
@Entity(Collections.ORGANIZATION_MEMBERSHIPS)
@Unique("UQ_organization_memberships_org_user", [
  "organization_id",
  "user_id",
])
@Index("IDX_organization_memberships_user_status", ["user_id", "status"])
@Index("IDX_organization_memberships_org_role_status", [
  "organization_id",
  "role",
  "status",
])
export class OrganizationMembership extends BaseEntity {
  @Column({ type: "uuid" })
  organization_id: string;

  @Column({ type: "uuid" })
  user_id: string;

  @Column({ type: "varchar", length: 20, default: MembershipRole.VIEWER })
  role: MembershipRole;

  @Column({ type: "varchar", length: 20, default: MembershipStatus.ACTIVE })
  status: MembershipStatus;

  @ManyToOne(() => Organization, { onDelete: "CASCADE" })
  @JoinColumn({ name: "organization_id" })
  organization: Organization;

  @ManyToOne(() => User, { onDelete: "CASCADE" })
  @JoinColumn({ name: "user_id" })
  user: User;
}
