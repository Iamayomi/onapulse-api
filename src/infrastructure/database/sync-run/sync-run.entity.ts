import { Column, Entity, Index } from 'typeorm';
import { Collections } from '@/common';
import { BaseEntity } from '../base';

@Entity(Collections.SYNC_RUNS)
@Index('IDX_sync_runs_source_started', [
  'organization_id',
  'data_source_id',
  'started_at',
])
export class SyncRun extends BaseEntity {
  @Index()
  @Column({ type: 'uuid' })
  organization_id: string;

  @Index()
  @Column({ type: 'uuid' })
  data_source_id: string;

  @Column({ type: 'uuid', nullable: true }) connector_id: string | null;
  @Column({ type: 'varchar', length: 32 }) kind: string; // snapshot|cdc|discovery
  @Column({ type: 'varchar', length: 32, default: 'running' }) status: string;
  @Column({ type: 'timestamptz', default: () => 'now()' }) started_at: Date;
  @Column({ type: 'timestamptz', nullable: true }) finished_at: Date | null;
  @Column({ type: 'int', default: 0 }) records_in: number;
  @Column({ type: 'int', default: 0 }) records_accepted: number;
  @Column({ type: 'int', default: 0 }) records_rejected: number;
  @Column({ type: 'varchar', length: 64, nullable: true }) safe_error_code:
    string | null;
  @Column({ type: 'jsonb', default: () => "'{}'" }) details: Record<
    string,
    unknown
  >;
}
