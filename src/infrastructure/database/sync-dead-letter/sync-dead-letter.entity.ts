import { Column, Entity, Index } from "typeorm";
import { Collections } from "@/common";
import { BaseEntity } from "../base";

@Entity(Collections.SYNC_DEAD_LETTERS)
@Index("IDX_sdl_source_created", ["organization_id", "data_source_id", "created_at"])
export class SyncDeadLetter extends BaseEntity {
  @Index() @Column({ type: "uuid" }) organization_id: string;
  @Index() @Column({ type: "uuid" }) data_source_id: string;
  @Column({ type: "uuid", nullable: true }) connector_id: string | null;
  @Column({ type: "varchar", length: 255, default: "default" }) stream_key: string;
  @Column({ type: "varchar", length: 255, nullable: true }) event_id: string | null;
  @Column({ type: "varchar", length: 128 }) reason: string;
  @Column({ type: "varchar", length: 64, nullable: true }) safe_error_code: string | null;
  @Column({ type: "jsonb", default: () => "'{}'" }) payload: Record<string, unknown>;
  /** Original event payload for operator replay (sanitized by ingest rules before normal storage path; stored as received for DLQ). */
  @Column({ type: "jsonb", default: () => "'{}'" }) raw_event: Record<string, unknown>;
  @Column({ type: "int", default: 0 }) replay_count: number;
  @Column({ type: "timestamptz", nullable: true }) last_replay_at: Date | null;
  @Column({ type: "timestamptz", nullable: true }) resolved_at: Date | null;
  @Column({ type: "varchar", length: 255, nullable: true }) resolution_note: string | null;
}
