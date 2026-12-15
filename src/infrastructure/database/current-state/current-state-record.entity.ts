import { Column, Entity, Index } from "typeorm";
import { Collections } from "@/common";
import { BaseEntity } from "../base";

@Entity(Collections.CURRENT_STATE_RECORDS)
@Index("UQ_csr_source_table_key", ["organization_id", "data_source_id", "table_name", "record_key"], { unique: true })
@Index("IDX_csr_source_table", ["organization_id", "data_source_id", "table_name"])
export class CurrentStateRecord extends BaseEntity {
  @Index() @Column({ type: "uuid" }) organization_id: string;
  @Index() @Column({ type: "uuid" }) data_source_id: string;
  @Column({ type: "varchar", length: 255 }) table_name: string;
  @Column({ type: "varchar", length: 512 }) record_key: string;
  @Column({ type: "varchar", length: 64, default: "v1" }) schema_version: string;
  @Column({ type: "jsonb", default: () => "'{}'" }) payload: Record<string, unknown>;
  @Column({ type: "timestamptz", nullable: true }) source_event_time: Date | null;
  @Column({ type: "varchar", length: 255, nullable: true }) last_event_id: string | null;
  @Column({ type: "boolean", default: false }) is_deleted: boolean;
}
