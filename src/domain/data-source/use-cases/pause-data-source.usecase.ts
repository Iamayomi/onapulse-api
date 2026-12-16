import { Injectable } from '@nestjs/common';
import { AuditAction, AuditResourceType, DataSourceStatus } from '@/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { ResponseBuilder, createNotFoundError } from '@/common/responses';
import { RecordAuditEventUseCase } from '@/domain/audit/use-cases/record-audit-event.usecase';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { toSafeDataSourceView } from '../data-source.mapper';
import { DataSourceSafeView } from '../interface/data-source.interface';

@Injectable()
export class PauseDataSourceUseCase {
  private readonly logger = new StructuredLogger(PauseDataSourceUseCase.name);
  constructor(
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: {
    organizationId: string;
    dataSourceId: string;
    actorUserId: string;
    requestId?: string;
  }): Promise<IApiResponse<{ source: DataSourceSafeView }>> {
    this.logger.entry('Executing PauseDataSourceUseCase', { organizationId: input?.organizationId, dataSourceId: input?.dataSourceId, actorUserId: input?.actorUserId, requestId: input?.requestId });
    try {
      const existing = await this.dataSourceRepo.findByIdForOrg(
        input.dataSourceId,
        input.organizationId,
      );
      if (!existing)
        return ResponseBuilder.error(createNotFoundError('Data source', 'id'));
      const updated = await this.dataSourceRepo.markStatus(
        existing.id,
        input.organizationId,
        { status: DataSourceStatus.PAUSED, safe_error_code: null },
      );
      await this.recordAuditEvent.execute({
        organization_id: input.organizationId,
        actor_user_id: input.actorUserId,
        action: AuditAction.DATA_SOURCE_PAUSED,
        resource_type: AuditResourceType.DATA_SOURCE,
        resource_id: existing.id,
        request_id: input.requestId,
      });
      return ResponseBuilder.success(
        { source: toSafeDataSourceView(updated ?? existing) },
        'Data source paused',
      );
    } catch (error) {
      this.logger.error('Pause data source failed', error);
      return ResponseBuilder.internalError('Failed to pause data source');
    }
  }
}
