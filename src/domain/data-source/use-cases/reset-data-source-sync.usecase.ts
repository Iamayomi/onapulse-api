import { Injectable } from '@nestjs/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { ResponseBuilder, createNotFoundError } from '@/common/responses';
import { AuditAction, AuditResourceType } from '@/common';
import { RecordAuditEventUseCase } from '@/domain/audit/use-cases/record-audit-event.usecase';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { SyncCheckpointRepository } from '@/infrastructure/database/sync-checkpoint/sync-checkpoint.repository';

@Injectable()
export class ResetDataSourceSyncUseCase {
  private readonly logger = new StructuredLogger(
    ResetDataSourceSyncUseCase.name,
  );
  constructor(
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly checkpointRepo: SyncCheckpointRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: {
    organizationId: string;
    dataSourceId: string;
    actorUserId: string;
    requestId?: string;
  }): Promise<IApiResponse<{ reset: boolean }>> {
    this.logger.entry('Executing ResetDataSourceSyncUseCase', { organizationId: input?.organizationId, dataSourceId: input?.dataSourceId, actorUserId: input?.actorUserId, requestId: input?.requestId });
    try {
      const source = await this.dataSourceRepo.findByIdForOrg(
        input.dataSourceId,
        input.organizationId,
      );
      if (!source)
        return ResponseBuilder.error(createNotFoundError('Data source', 'id'));
      await this.checkpointRepo.clearForSource(
        input.organizationId,
        input.dataSourceId,
      );
      await this.recordAuditEvent.execute({
        organization_id: input.organizationId,
        actor_user_id: input.actorUserId,
        action: AuditAction.DATA_SOURCE_SYNC_RESET,
        resource_type: AuditResourceType.DATA_SOURCE,
        resource_id: source.id,
        metadata: { mode: 'checkpoints_cleared_for_resnapshot' },
        request_id: input.requestId,
      });
      return ResponseBuilder.success(
        { reset: true },
        'Sync checkpoints reset; connector will resnapshot on next cycle',
      );
    } catch (error) {
      this.logger.error('Reset sync failed', error);
      return ResponseBuilder.internalError('Failed to reset sync');
    }
  }
}
