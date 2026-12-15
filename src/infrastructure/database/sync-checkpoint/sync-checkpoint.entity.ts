import { Column, Entity, Index } from "typeorm";
import { Collections } from "@/common";
import { BaseEntity } from "../base";

@Entity(Collections.SYNC_CHECKPOINTS)
@Index("UQ_sync_cp_source_stream", ["organization_id", "data_source_id", "stream_key"], { unique: true, where: "deleted_at IS NULL" })
export class SyncCheckpoint extends BaseEntity {
  @Index() @Column({ type: "uuid" }) organization_id: string;
  @Index() @Column({ type: "uuid" }) data_source_id: string;
  @Column({ type: "uuid", nullable: true }) connector_id: string | null;
  @Column({ type: "varchar", length: 255, default: "default" }) stream_key: string;
  @Column({ type: "jsonb", default: () => "'{}'" }) checkpoint: Record<string, unknown>;
  @Column({ type: "varchar", length: 32, default: "idle" }) status: string;
  @Column({ type: "timestamptz", nullable: true }) last_event_at: Date | null;
  @Column({ type: "timestamptz", nullable: true }) last_accepted_at: Date | null;
  @Column({ type: "varchar", length: 64, nullable: true }) safe_error_code: string | null;
  @Column({ type: "varchar", length: 128, nullable: true }) schema_hash: string | null;
}
