import { Entity, Column, Index, ManyToOne, JoinColumn } from "typeorm";
import { Collections } from "@/common";
import { BaseEntity } from "../base";
import { User } from "../user/user.entity";

export enum AuthProvider {
  GOOGLE = "google",
  GITHUB = "github",
  APPLE = "apple",
}

/**
 * UserIdentity — links an external auth provider identity to a local user.
 *
 * `provider_subject` is the provider's stable identifier (e.g. Google `sub`),
 * not the email (emails can change / be re-provisioned). A single user may own
 * multiple identities (one per provider), and a provider subject maps to at
 * most one user.
 */
@Entity(Collections.USER_IDENTITIES)
@Index("UQ_user_identities_provider_subject", ["provider", "provider_subject"], {
  unique: true,
  where: "deleted_at IS NULL",
})
@Index("UQ_user_identities_user_provider", ["user_id", "provider"], {
  unique: true,
  where: "deleted_at IS NULL",
})
@Index("IDX_user_identities_user_id", ["user_id"])
export class UserIdentity extends BaseEntity {
  @Column({ type: "uuid" })
  user_id: string;

  @Column({ type: "varchar", length: 32 })
  provider: AuthProvider;

  /** Provider's stable subject identifier (e.g. Google `sub`). */
  @Column({ type: "varchar", length: 255 })
  provider_subject: string;

  @Column({ type: "varchar", length: 255, nullable: true })
  email: string | null;

  @Column({ type: "boolean", default: false })
  email_verified: boolean;

  @ManyToOne(() => User, { onDelete: "CASCADE" })
  @JoinColumn({ name: "user_id" })
  user: User;
}
