import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { ResponseBuilder, createNotFoundError } from '@/common/responses';
import { AuditAction, AuditResourceType } from '@/common';
import { RecordAuditEventUseCase } from '@/domain/audit/use-cases/record-audit-event.usecase';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { QueueJobName, QueueName } from '@/infrastructure/queue/queue.constants';
import type { BackfillDataSourceJob } from './run-clickhouse-backfill-queue.usecase';

@Injectable()
export class EnqueueClickHouseBackfillUseCase {
  private readonly logger = new StructuredLogger(EnqueueClickHouseBackfillUseCase.name);

  constructor(
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
    @InjectQueue(QueueName.ClickHouseBackfill)
    private readonly queue: Queue<BackfillDataSourceJob>,
  ) {}

  async execute(input: {
    organizationId: string;
    dataSourceId: string;
    actorUserId: string;
    requestId?: string;
    limit?: number;
    resetCursor?: boolean;
  }): Promise<IApiResponse<{ queued: boolean; jobId: string }>> {
    this.logger.entry('Executing EnqueueClickHouseBackfillUseCase', {
      organizationId: input.organizationId,
      dataSourceId: input.dataSourceId,
      actorUserId: input.actorUserId,
      requestId: input.requestId,
      limit: input.limit,
      resetCursor: input.resetCursor,
    });

    try {
      const source = await this.dataSourceRepo.findByIdForOrg(input.dataSourceId, input.organizationId);
      if (!source) return ResponseBuilder.error(createNotFoundError('Data source', 'id'));

      const jobId = `${QueueJobName.BackfillDataSource}:${input.dataSourceId}:${input.resetCursor ? 'reset' : 'resume'}`;
      await this.queue.add(
        QueueJobName.BackfillDataSource,
        {
          organizationId: input.organizationId,
          dataSourceId: input.dataSourceId,
          limit: Math.min(Math.max(input.limit ?? 1000, 1), 5000),
          resetCursor: !!input.resetCursor,
        },
        {
          jobId,
          removeOnComplete: 100,
          removeOnFail: 100,
          attempts: 3,
          backoff: { type: 'exponential', delay: 5000 },
        },
      );

      await this.recordAuditEvent.execute({
        organization_id: input.organizationId,
        actor_user_id: input.actorUserId,
        action: AuditAction.DATA_SOURCE_CLICKHOUSE_BACKFILL,
        resource_type: AuditResourceType.DATA_SOURCE,
        resource_id: input.dataSourceId,
        metadata: { queued: true, jobId, limit: input.limit ?? 1000, resetCursor: !!input.resetCursor },
        request_id: input.requestId,
      });

      return ResponseBuilder.success({ queued: true, jobId }, 'ClickHouse backfill queued');
    } catch (error) {
      this.logger.error('Failed to enqueue ClickHouse backfill', error);
      return ResponseBuilder.internalError('Failed to queue ClickHouse backfill');
    }
  }
}
