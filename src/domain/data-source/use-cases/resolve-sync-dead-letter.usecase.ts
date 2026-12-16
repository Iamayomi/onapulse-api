import { Injectable } from '@nestjs/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { ResponseBuilder, createNotFoundError } from '@/common/responses';
import { AuditAction, AuditResourceType } from '@/common';
import { RecordAuditEventUseCase } from '@/domain/audit/use-cases/record-audit-event.usecase';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { SyncDeadLetterRepository } from '@/infrastructure/database/sync-dead-letter/sync-dead-letter.repository';

@Injectable()
export class ResolveSyncDeadLetterUseCase {
  private readonly logger = new StructuredLogger(
    ResolveSyncDeadLetterUseCase.name,
  );
  constructor(
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly deadLetterRepo: SyncDeadLetterRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: {
    organizationId: string;
    dataSourceId: string;
    deadLetterId: string;
    actorUserId: string;
    note?: string;
    requestId?: string;
  }): Promise<IApiResponse<{ resolved: boolean }>> {
    this.logger.entry('Executing ResolveSyncDeadLetterUseCase', { organizationId: input?.organizationId, dataSourceId: input?.dataSourceId, deadLetterId: input?.deadLetterId, actorUserId: input?.actorUserId, requestId: input?.requestId });
    try {
      const source = await this.dataSourceRepo.findByIdForOrg(
        input.dataSourceId,
        input.organizationId,
      );
      if (!source)
        return ResponseBuilder.error(createNotFoundError('Data source', 'id'));
      const resolved = await this.deadLetterRepo.resolve(
        input.deadLetterId,
        input.organizationId,
        input.dataSourceId,
        input.note,
      );
      if (!resolved)
        return ResponseBuilder.error(createNotFoundError('Dead letter', 'id'));
      await this.recordAuditEvent.execute({
        organization_id: input.organizationId,
        actor_user_id: input.actorUserId,
        action: AuditAction.DATA_SOURCE_DEAD_LETTER_RESOLVED,
        resource_type: AuditResourceType.DATA_SOURCE,
        resource_id: source.id,
        metadata: { deadLetterId: input.deadLetterId },
        request_id: input.requestId,
      });
      return ResponseBuilder.success(
        { resolved: true },
        'Dead letter resolved',
      );
    } catch (error) {
      this.logger.error('Resolve dead letter failed', error);
      return ResponseBuilder.internalError('Failed to resolve dead letter');
    }
  }
}
