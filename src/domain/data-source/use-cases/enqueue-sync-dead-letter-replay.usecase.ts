import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { AuditAction, AuditResourceType } from '@/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { ResponseBuilder, createNotFoundError } from '@/common/responses';
import { RecordAuditEventUseCase } from '@/domain/audit/use-cases/record-audit-event.usecase';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { QueueJobName, QueueName } from '@/infrastructure/queue/queue.constants';
import type { ReplayDataSourceDeadLettersJob } from './run-sync-dead-letter-replay-queue.usecase';

@Injectable()
export class EnqueueSyncDeadLetterReplayUseCase {
  private readonly logger = new StructuredLogger(EnqueueSyncDeadLetterReplayUseCase.name);

  constructor(
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
    @InjectQueue(QueueName.SyncMaintenance)
    private readonly queue: Queue<ReplayDataSourceDeadLettersJob | Record<string, unknown>>,
  ) {}

  async execute(input: {
    organizationId: string;
    dataSourceId: string;
    actorUserId: string;
    requestId?: string;
    limit?: number;
  }): Promise<IApiResponse<{ queued: boolean; jobId: string }>> {
    this.logger.entry('Executing EnqueueSyncDeadLetterReplayUseCase', {
      organizationId: input.organizationId,
      dataSourceId: input.dataSourceId,
      actorUserId: input.actorUserId,
      requestId: input.requestId,
      limit: input.limit,
    });

    try {
      const source = await this.dataSourceRepo.findByIdForOrg(input.dataSourceId, input.organizationId);
      if (!source) return ResponseBuilder.error(createNotFoundError('Data source', 'id'));

      const limit = Math.min(Math.max(input.limit ?? 100, 1), 1000);
      const jobId = `${QueueJobName.ReplayDataSourceDeadLetters}:${input.dataSourceId}:manual`;
      await this.queue.add(
        QueueJobName.ReplayDataSourceDeadLetters,
        {
          organizationId: input.organizationId,
          dataSourceId: input.dataSourceId,
          limit,
        } satisfies ReplayDataSourceDeadLettersJob,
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
        action: AuditAction.DATA_SOURCE_DEAD_LETTERS_REPLAYED,
        resource_type: AuditResourceType.DATA_SOURCE,
        resource_id: input.dataSourceId,
        metadata: { queued: true, jobId, limit },
        request_id: input.requestId,
      });

      return ResponseBuilder.success({ queued: true, jobId }, 'Dead-letter replay queued');
    } catch (error) {
      this.logger.error('Failed to enqueue dead-letter replay', error);
      return ResponseBuilder.internalError('Failed to queue dead-letter replay');
    }
  }
}
