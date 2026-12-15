import { Entity, Column, Index } from "typeorm";
import { Collections, OrganizationStatus } from "@/common";
import { BaseEntity } from "../base";

/**
 * Organization (workspace) — the tenant boundary. Every tenant-owned resource
 * references an organization, and access is derived from membership rows rather
 * than from a client-supplied organization ID.
 */
@Entity(Collections.ORGANIZATIONS)
export class Organization extends BaseEntity {
  @Column({ type: "varchar", length: 255 })
  name: string;

  @Column({ type: "varchar", length: 255, unique: true })
  slug: string;

  @Index()
  @Column({
    type: "varchar",
    length: 20,
    default: OrganizationStatus.ACTIVE,
  })
  status: OrganizationStatus;
}
