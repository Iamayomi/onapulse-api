import {
  Entity,
  Column,
  Index,
  PrimaryGeneratedColumn,
  CreateDateColumn,
} from "typeorm";
import { Collections } from "@/common";

/**
 * AuditEvent — append-only record of a security-sensitive action.
 *
 * Deliberately does not extend `BaseEntity`: audit rows are never updated or
 * soft-deleted, so they carry only an id and a creation timestamp. `metadata`
 * must contain allow-listed values only; secrets and raw customer records never
 * belong here.
 */
@Entity(Collections.AUDIT_EVENTS)
@Index("IDX_audit_events_org_created", ["organization_id", "created_at"])
@Index("IDX_audit_events_resource", ["resource_type", "resource_id"])
export class AuditEvent {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid", nullable: true })
  organization_id: string | null;

  @Column({ type: "uuid", nullable: true })
  actor_user_id: string | null;

  @Column({ type: "varchar", length: 100 })
  action: string;

  @Column({ type: "varchar", length: 100, nullable: true })
  resource_type: string | null;

  @Column({ type: "uuid", nullable: true })
  resource_id: string | null;

  @Column({ type: "jsonb", default: () => "'{}'" })
  metadata: Record<string, unknown>;

  @Column({ type: "varchar", length: 100, nullable: true })
  request_id: string | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  created_at: Date;
}
