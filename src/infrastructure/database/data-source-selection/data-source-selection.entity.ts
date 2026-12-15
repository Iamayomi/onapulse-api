import { Column, Entity, Index } from "typeorm";
import { Collections } from "@/common";
import { BaseEntity } from "../base";

/**
 * Per-source discovery + selection metadata (no sampled row values, no secrets).
 * Stores discovered schema shape and the tenant's selected tables/fields/masking rules.
 */
@Entity(Collections.DATA_SOURCE_SELECTIONS)
@Index("UQ_dss_org_source_active", ["organization_id", "data_source_id"], { unique: true, where: "deleted_at IS NULL" })
export class DataSourceSelection extends BaseEntity {
  @Index()
  @Column({ type: "uuid" })
  organization_id: string;

  @Index()
  @Column({ type: "uuid" })
  data_source_id: string;

  /** Discovered schema snapshot (tables/collections + columns/fields). Metadata only. */
  @Column({ type: "jsonb", default: () => "'[]'" })
  discovered_schema: unknown[];

  /** Selected tables/collections (and optionally columns) for sync. */
  @Column({ type: "jsonb", default: () => "'[]'" })
  selected_tables: unknown[];

  /** Sensitive field rules (exclude/mask) applied before data leaves customer network. */
  @Column({ type: "jsonb", default: () => "'[]'" })
  sensitive_fields: unknown[];

  @Column({ type: "int", default: 1 })
  config_version: number;

  /** Hash of discovered schema metadata; used to detect source schema drift. */
  @Column({ type: "varchar", length: 128, nullable: true })
  schema_hash: string | null;

  @Column({ type: "timestamptz", nullable: true })
  last_discovered_at: Date | null;
}
