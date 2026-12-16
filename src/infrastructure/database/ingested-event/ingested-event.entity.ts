import { Column, Entity, Index } from "typeorm";
import { Collections } from "@/common";
import { BaseEntity } from "../base";

@Entity(Collections.INGESTED_EVENTS)
@Index("UQ_ingested_event_dedupe", ["organization_id", "data_source_id", "event_id"], { unique: true })
export class IngestedEvent extends BaseEntity {
  @Index() @Column({ type: "uuid" }) organization_id: string;
  @Index() @Column({ type: "uuid" }) data_source_id: string;
  @Column({ type: "varchar", length: 255 }) event_id: string;

  @Column({ type: "int", default: 1 })
  contract_version: number;

  @Column({ type: "varchar", length: 255, nullable: true })
  source_position: string | null;
  @Column({ type: "varchar", length: 255, nullable: true }) table_name: string | null;
  @Column({ type: "varchar", length: 32, nullable: true }) op: string | null;
  @Column({ type: "jsonb", default: () => "'{}'" }) payload: Record<string, unknown>;
  @Column({ type: "jsonb", default: () => "'{}'" }) mapped_payload: Record<string, unknown>;
  @Column({ type: "varchar", length: 64, nullable: true }) schema_version: string | null;
  @Column({ type: "timestamptz", nullable: true }) source_event_time: Date | null;
  @Column({ type: "timestamptz", default: () => "now()" }) accepted_at: Date;
}
