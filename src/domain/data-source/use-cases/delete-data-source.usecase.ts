import { Injectable } from '@nestjs/common';
import { DataSourceStatus } from '@/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { ResponseBuilder, createNotFoundError } from '@/common/responses';
import { RecordAuditEventService } from '@/domain/audit/record-audit-event.service';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { ConnectorInstanceRepository } from '@/infrastructure/database/connector-instance/connector-instance.repository';

@Injectable()
export class DeleteDataSourceUseCase {
  private readonly logger = new StructuredLogger(DeleteDataSourceUseCase.name);
  constructor(
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly connectorRepo: ConnectorInstanceRepository,
    private readonly audit: RecordAuditEventService,
  ) {}

  async execute(input: {
    organizationId: string;
    dataSourceId: string;
    actorUserId: string;
    requestId?: string;
  }): Promise<IApiResponse<{ deleted: boolean }>> {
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

      await this.audit.record({
        organization_id: input.organizationId,
        actor_user_id: input.actorUserId,
        action: 'data_source.deleted',
        resource_type: 'data_source',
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
