import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Job, Queue } from 'bullmq';
import type { EnvironmentConfig } from '@/config';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { QueueJobName, QueueName } from '@/infrastructure/queue/queue.constants';
import { ReplaySyncDeadLettersUseCase } from './replay-sync-dead-letters.usecase';
import { SyncDeadLetterRepository } from '@/infrastructure/database/sync-dead-letter/sync-dead-letter.repository';

export interface ReplayDataSourceDeadLettersJob {
  organizationId: string;
  dataSourceId: string;
  limit: number;
}

@Processor(QueueName.SyncMaintenance)
export class RunSyncDeadLetterReplayQueueUseCase extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(RunSyncDeadLetterReplayQueueUseCase.name);
  private readonly enabled: boolean;
  private readonly intervalMs: number;
  private readonly startupDelayMs: number;
  private readonly batchLimit: number;
  private readonly sourceScanLimit: number;

  constructor(
    private readonly config: ConfigService<EnvironmentConfig, true>,
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly deadLetterRepo: SyncDeadLetterRepository,
    private readonly replayDeadLetters: ReplaySyncDeadLettersUseCase,
    @InjectQueue(QueueName.SyncMaintenance)
    private readonly queue: Queue<ReplayDataSourceDeadLettersJob | Record<string, unknown>>,
  ) {
    super();
    const cfg = this.config.get('sync_maintenance.dead_letter_replay', { infer: true });
    this.enabled = cfg.enabled;
    this.intervalMs = cfg.interval_ms;
    this.startupDelayMs = cfg.startup_delay_ms;
    this.batchLimit = cfg.batch_limit;
    this.sourceScanLimit = cfg.source_scan_limit;
  }

  async onModuleInit(): Promise<void> {
    if (!this.enabled) return;
    try {
      await this.queue.upsertJobScheduler(
        QueueJobName.ScanSyncDeadLetters,
        { every: this.intervalMs },
        {
          name: QueueJobName.ScanSyncDeadLetters,
          data: {},
          opts: { removeOnComplete: 100, removeOnFail: 100 },
        },
      );
      await this.queue.add(
        QueueJobName.ScanSyncDeadLetters,
        { trigger: 'startup' },
        { jobId: `${QueueJobName.ScanSyncDeadLetters}:startup`, delay: this.startupDelayMs, removeOnComplete: 100, removeOnFail: 100 },
      );
      this.logger.log(`Sync dead-letter replay queue scheduled (interval=${this.intervalMs}ms)`);
    } catch (error) {
      this.logger.warn(`Failed to schedule dead-letter replay queue: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async process(job: Job<ReplayDataSourceDeadLettersJob | Record<string, unknown>>): Promise<void> {
    if (job.name === QueueJobName.ScanSyncDeadLetters) {
      const sources = await this.dataSourceRepo.listActive(this.sourceScanLimit);
      for (const source of sources) {
        const unresolved = await this.deadLetterRepo.countUnresolvedForSource(source.organization_id, source.id);
        if (unresolved <= 0) continue;
        await this.queue.add(
          QueueJobName.ReplayDataSourceDeadLetters,
          { organizationId: source.organization_id, dataSourceId: source.id, limit: this.batchLimit },
          { jobId: `${QueueJobName.ReplayDataSourceDeadLetters}:${source.id}`, removeOnComplete: 100, removeOnFail: 100, attempts: 3, backoff: { type: 'exponential', delay: 5000 } },
        );
      }
      return;
    }

    if (job.name === QueueJobName.ReplayDataSourceDeadLetters) {
      const data = job.data as ReplayDataSourceDeadLettersJob;
      await this.replayDeadLetters.execute({
        organizationId: data.organizationId,
        dataSourceId: data.dataSourceId,
        actorUserId: null,
        requestId: undefined,
        limit: data.limit,
      });
      return;
    }

    this.logger.warn(`Unknown sync maintenance job: ${job.name}`);
  }
}
