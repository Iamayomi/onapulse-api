import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import {
  createNotFoundError,
  createUnauthenticatedError,
  ResponseBuilder,
} from '@/common/responses';
import {
  hashConnectorCredential,
  safeEqualHex,
} from '@/common/utils/connector-auth.util';
import { AuditAction, AuditResourceType } from '@/common';
import { RecordAuditEventUseCase } from '@/domain/audit/use-cases/record-audit-event.usecase';
import { ConnectorInstanceRepository } from '@/infrastructure/database/connector-instance/connector-instance.repository';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { DataSourceSelectionRepository } from '@/infrastructure/database/data-source-selection/data-source-selection.repository';

@Injectable()
export class ReportConnectorDiscoveryUseCase {
  private readonly logger = new StructuredLogger(
    ReportConnectorDiscoveryUseCase.name,
  );
  constructor(
    private readonly connectorRepo: ConnectorInstanceRepository,
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly selectionRepo: DataSourceSelectionRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: {
    connectorId: string;
    connectorCredential: string;
    discoveredSchema: unknown[];
  }): Promise<IApiResponse<{ accepted: boolean }>> {
    this.logger.entry('Executing ReportConnectorDiscoveryUseCase', { connectorId: input?.connectorId });
    try {
      const connector = await this.connectorRepo.findById(input.connectorId);
      if (!connector || !connector.credential_ref || connector.revoked_at) {
        return ResponseBuilder.error(
          createUnauthenticatedError('Connector not authorized'),
        );
      }
      const ref = hashConnectorCredential(input.connectorCredential || '');
      if (!safeEqualHex(ref, connector.credential_ref)) {
        return ResponseBuilder.error(
          createUnauthenticatedError('Connector not authorized'),
        );
      }
      const source = await this.dataSourceRepo.findByIdForOrg(
        connector.data_source_id,
        connector.organization_id,
      );
      if (!source)
        return ResponseBuilder.error(createNotFoundError('Data source', 'id'));

      // Metadata only. Do not store sampled row values.
      const schema = Array.isArray(input.discoveredSchema)
        ? input.discoveredSchema.slice(0, 2000)
        : [];
      const schemaHash = createHash('sha256')
        .update(JSON.stringify(schema))
        .digest('hex');
      const existing = await this.selectionRepo.findForSource(
        connector.organization_id,
        source.id,
      );
      const previousHash = (existing as any)?.schema_hash ?? null;
      const hasSelection =
        Array.isArray((existing as any)?.selected_tables) &&
        ((existing as any).selected_tables as any[]).length > 0;
      const driftDetected = !!(
        previousHash &&
        previousHash !== schemaHash &&
        hasSelection
      );
      await this.selectionRepo.upsertForSource(
        connector.organization_id,
        source.id,
        {
          discovered_schema: schema as unknown[],
          last_discovered_at: new Date(),
          schema_hash: schemaHash,
        },
      );
      if (driftDetected) {
        await this.dataSourceRepo.markStatus(
          source.id,
          connector.organization_id,
          {
            status: 'degraded' as any,
            safe_error_code: 'SCHEMA_DRIFT_DETECTED' as any,
          } as any,
        );
      }

      await this.recordAuditEvent.execute({
        organization_id: connector.organization_id,
        actor_user_id: null,
        action: AuditAction.DATA_SOURCE_SCHEMA_DISCOVERED_BY_CONNECTOR,
        resource_type: AuditResourceType.DATA_SOURCE,
        resource_id: source.id,
        metadata: {
          engine: source.engine,
          itemCount: schema.length,
          connectorId: connector.id,
          schemaHash,
          driftDetected,
        },
      });

      return ResponseBuilder.success({ accepted: true }, 'Discovery accepted');
    } catch (error) {
      this.logger.error('Report connector discovery failed', error);
      return ResponseBuilder.internalError('Failed to accept discovery');
    }
  }
}
