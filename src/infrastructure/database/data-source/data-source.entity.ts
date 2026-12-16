import { Column, Entity, Index } from "typeorm";
import {
  Collections,
  DataSourceConnectionMode,
  DataSourceEngine,
  DataSourceStatus,
} from "@/common";
import { BaseEntity } from "../base";

/**
 * A customer-owned data source (e.g. their PostgreSQL). Tenant-scoped by
 * organization_id. Secrets are never stored here — only a reference to an
 * encrypted secret record.
 */
@Entity(Collections.DATA_SOURCES)
@Index("IDX_data_sources_org_status", ["organization_id", "status"])
@Index("UQ_data_sources_org_name_active", ["organization_id", "name"], {
  unique: true,
  where: "deleted_at IS NULL",
})
export class DataSource extends BaseEntity {
  @Index()
  @Column({ type: "uuid" })
  organization_id: string;

  @Column({ type: "varchar", length: 120 })
  name: string;

  @Column({ type: "varchar", length: 32 })
  engine: DataSourceEngine;

  @Column({
    type: "varchar",
    length: 32,
    default: DataSourceConnectionMode.CONNECTOR_AGENT,
  })
  connection_mode: DataSourceConnectionMode;

  @Index()
  @Column({ type: "varchar", length: 20, default: DataSourceStatus.PENDING })
  status: DataSourceStatus;

  @Column({ type: "varchar", length: 255, nullable: true })
  host: string | null;

  @Column({ type: "int", nullable: true })
  port: number | null;

  @Column({ type: "varchar", length: 255, nullable: true })
  database_name: string | null;

  @Column({ type: "varchar", length: 32, default: "require" })
  tls_mode: string;

  /** Reference to encrypted secret store (source_credentials.id). Never a secret. */
  @Column({ type: "uuid", nullable: true })
  credential_secret_ref: string | null;

  /** Versioned, validated engine-specific options; no plaintext secrets. */
  @Column({ type: "jsonb", default: () => "'{}'" })
  source_config: Record<string, unknown>;

  @Column({ type: "uuid", nullable: true })
  connector_id: string | null;

  @Column({ type: "timestamptz", nullable: true })
  last_tested_at: Date | null;

  @Column({ type: "timestamptz", nullable: true })
  last_connected_at: Date | null;

  @Column({ type: "timestamptz", nullable: true })
  last_sync_at: Date | null;

  /** Cursor for chunked ClickHouse backfill (last Postgres ingested_events.id sent). */
  @Column({ type: "varchar", length: 255, nullable: true })
  clickhouse_events_cursor: string | null;

  /** Cursor for chunked ClickHouse backfill (last Postgres current_state.id sent). */
  @Column({ type: "varchar", length: 255, nullable: true })
  clickhouse_state_cursor: string | null;

  @Column({ type: "varchar", length: 64, nullable: true })
  safe_error_code: string | null;

  @Column({ type: "uuid", nullable: true })
  created_by: string | null;
}
