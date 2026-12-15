import { Column, Entity, Index } from "typeorm";
import { Collections, ConnectorStatus } from "@/common";
import { BaseEntity } from "../base";

/**
 * A connector agent identity bound to one organization and one data source.
 * `credential_ref` stores only a hash/reference fingerprint — never the secret.
 */
@Entity(Collections.CONNECTOR_INSTANCES)
@Index("IDX_connector_instances_org_source", ["organization_id", "data_source_id"])
export class ConnectorInstance extends BaseEntity {
  @Index()
  @Column({ type: "uuid" })
  organization_id: string;

  @Index()
  @Column({ type: "uuid" })
  data_source_id: string;

  @Index()
  @Column({ type: "varchar", length: 20, default: ConnectorStatus.UNPAIRED })
  status: ConnectorStatus;

  @Column({ type: "varchar", length: 100, nullable: true })
  agent_version: string | null;

  /** Hash/reference only; the raw credential is shown once at registration. */
  @Column({ type: "varchar", length: 255, nullable: true })
  credential_ref: string | null;

  @Column({ type: "timestamptz", nullable: true })
  last_heartbeat_at: Date | null;

  @Column({ type: "varchar", length: 64, nullable: true })
  last_error_code: string | null;

  @Column({ type: "jsonb", default: () => "'{}'" })
  capabilities: Record<string, unknown>;

  @Column({ type: "timestamptz", nullable: true })
  revoked_at: Date | null;
}
