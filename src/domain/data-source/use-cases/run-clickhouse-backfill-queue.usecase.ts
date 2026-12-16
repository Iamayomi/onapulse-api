import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Job, Queue } from 'bullmq';
import type { ClickHouseConfig, EnvironmentConfig } from '@/config';
import { ClickHouseService } from '@/infrastructure/clickhouse/clickhouse.service';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { QueueJobName, QueueName } from '@/infrastructure/queue/queue.constants';
import { BackfillClickHouseUseCase } from './backfill-clickhouse.usecase';

export interface BackfillDataSourceJob {
  organizationId: string;
  dataSourceId: string;
  limit: number;
  resetCursor?: boolean;
}

@Processor(QueueName.ClickHouseBackfill)
export class RunClickHouseBackfillQueueUseCase extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(RunClickHouseBackfillQueueUseCase.name);
  private readonly clickhouseConfig: ClickHouseConfig;

  constructor(
    private readonly config: ConfigService<EnvironmentConfig>,
    private readonly clickhouse: ClickHouseService,
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly backfill: BackfillClickHouseUseCase,
    @InjectQueue(QueueName.ClickHouseBackfill)
    private readonly queue: Queue,
  ) {
    super();
    this.clickhouseConfig = this.config.get<ClickHouseConfig>('clickhouse', { infer: true });
  }

  async onModuleInit(): Promise<void> {
    const { backfill } = this.clickhouseConfig;
    if (!backfill.enabled) return;
    if (!this.clickhouse.isEnabled()) {
      this.logger.log('ClickHouse backfill worker not started: ClickHouse is not configured');
      return;
    }

    try {
      await this.queue.upsertJobScheduler(
        QueueJobName.ScanClickHouseBackfill,
        { every: backfill.interval_ms },
        {
          name: QueueJobName.ScanClickHouseBackfill,
          data: {},
          opts: { removeOnComplete: 100, removeOnFail: 100 },
        },
      );

      await this.queue.add(
        QueueJobName.ScanClickHouseBackfill,
        { trigger: 'startup' },
        {
          jobId: `${QueueJobName.ScanClickHouseBackfill}:startup`,
          delay: backfill.startup_delay_ms,
          removeOnComplete: 100,
          removeOnFail: 100,
        },
      );

      this.logger.log(`ClickHouse backfill queue scheduled (interval=${backfill.interval_ms}ms)`);
    } catch (error) {
      this.logger.warn(
        `Failed to schedule ClickHouse backfill queue: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async process(job: Job<BackfillDataSourceJob | Record<string, unknown>>): Promise<void> {
    if (job.name === QueueJobName.ScanClickHouseBackfill) {
      await this.enqueueActiveSources();
      return;
    }

    if (job.name === QueueJobName.BackfillDataSource) {
      await this.processDataSource(job.data as BackfillDataSourceJob);
      return;
    }

    this.logger.warn(`Unknown ClickHouse backfill job: ${job.name}`);
  }

  private async enqueueActiveSources(): Promise<void> {
    if (!this.clickhouse.isEnabled()) return;

    const sources = await this.dataSourceRepo.listActive(this.clickhouseConfig.backfill.source_scan_limit);
    for (const source of sources) {
      await this.queue.add(
        QueueJobName.BackfillDataSource,
        {
          organizationId: source.organization_id,
          dataSourceId: source.id,
          limit: this.clickhouseConfig.backfill.batch_limit,
          resetCursor: false,
        } satisfies BackfillDataSourceJob,
        {
          jobId: `${QueueJobName.BackfillDataSource}:${source.id}`,
          removeOnComplete: 100,
          removeOnFail: 100,
          attempts: 3,
          backoff: { type: 'exponential', delay: 5000 },
        },
      );
    }
  }

  private async processDataSource(data: BackfillDataSourceJob): Promise<void> {
    await this.backfill.execute({
      organizationId: data.organizationId,
      dataSourceId: data.dataSourceId,
      actorUserId: null,
      requestId: undefined,
      limit: data.limit,
      resetCursor: data.resetCursor ?? false,
    });
  }
}
