import { Injectable } from '@nestjs/common';
import { DataSourceStatus } from '@/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { ResponseBuilder, createNotFoundError } from '@/common/responses';
import { AuditAction, AuditResourceType } from '@/common';
import { RecordAuditEventUseCase } from '@/domain/audit/use-cases/record-audit-event.usecase';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { ConnectorInstanceRepository } from '@/infrastructure/database/connector-instance/connector-instance.repository';

@Injectable()
export class DeleteDataSourceUseCase {
  private readonly logger = new StructuredLogger(DeleteDataSourceUseCase.name);
  constructor(
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly connectorRepo: ConnectorInstanceRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: {
    organizationId: string;
    dataSourceId: string;
    actorUserId: string;
    requestId?: string;
  }): Promise<IApiResponse<{ deleted: boolean }>> {
    this.logger.entry('Executing DeleteDataSourceUseCase', { organizationId: input?.organizationId, dataSourceId: input?.dataSourceId, actorUserId: input?.actorUserId, requestId: input?.requestId });
    try {
      const existing = await this.dataSourceRepo.findByIdForOrg(
        input.dataSourceId,
        input.organizationId,
      );
      if (!existing)
        return ResponseBuilder.error(createNotFoundError('Data source', 'id'));

      await this.dataSourceRepo.markStatus(existing.id, input.organizationId, {
        status: DataSourceStatus.DELETING,
        safe_error_code: null,
      });
      // Revoke connector identities bound to this source.
      const connectors = await this.connectorRepo.listForSource(
        input.organizationId,
        existing.id,
      );
      for (const c of connectors) {
        await this.connectorRepo.revoke(c.id, input.organizationId);
      }
      await this.dataSourceRepo.softDeleteById(existing.id);

      await this.recordAuditEvent.execute({
        organization_id: input.organizationId,
        actor_user_id: input.actorUserId,
        action: AuditAction.DATA_SOURCE_DELETED,
        resource_type: AuditResourceType.DATA_SOURCE,
        resource_id: existing.id,
        request_id: input.requestId,
        metadata: { name: existing.name },
      });
      return ResponseBuilder.success({ deleted: true }, 'Data source deleted');
    } catch (error) {
      this.logger.error('Delete data source failed', error);
      return ResponseBuilder.internalError('Failed to delete data source');
    }
  }
}
