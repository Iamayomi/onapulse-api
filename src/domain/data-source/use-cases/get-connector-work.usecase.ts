import { Injectable } from '@nestjs/common';
import { ConnectorStatus } from '@/common';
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
import { ConnectorInstanceRepository } from '@/infrastructure/database/connector-instance/connector-instance.repository';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { DataSourceSelectionRepository } from '@/infrastructure/database/data-source-selection/data-source-selection.repository';
import { SyncCheckpointRepository } from '@/infrastructure/database/sync-checkpoint/sync-checkpoint.repository';

@Injectable()
export class GetConnectorWorkUseCase {
  private readonly logger = new StructuredLogger(GetConnectorWorkUseCase.name);
  constructor(
    private readonly connectorRepo: ConnectorInstanceRepository,
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly selectionRepo: DataSourceSelectionRepository,
    private readonly checkpointRepo: SyncCheckpointRepository,
  ) {}

  async execute(input: {
    connectorId: string;
    connectorCredential: string;
  }): Promise<IApiResponse<{ work: unknown }>> {
    this.logger.entry('Executing GetConnectorWorkUseCase', { connectorId: input?.connectorId });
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

      const selection = await this.selectionRepo.findForSource(
        connector.organization_id,
        source.id,
      );
      const checkpoints = await this.checkpointRepo.findForSource(
        connector.organization_id,
        source.id,
      );

      // Never return secret refs/values. Connector already holds its own credential.
      return ResponseBuilder.success(
        {
          work: {
            connectorId: connector.id,
            organizationId: connector.organization_id,
            dataSource: {
              id: source.id,
              engine: source.engine,
              host: source.host,
              port: source.port,
              database_name: source.database_name,
              tls_mode: source.tls_mode,
              status: source.status,
              source_config: source.source_config ?? {},
            },
            selection: selection
              ? {
                  selectedTables: selection.selected_tables ?? [],
                  sensitiveFields: selection.sensitive_fields ?? [],
                  configVersion: selection.config_version ?? 1,
                  schemaHash: selection.schema_hash ?? null,
                }
              : {
                  selectedTables: [],
                  sensitiveFields: [],
                  configVersion: 1,
                  schemaHash: null,
                },
            checkpoints: checkpoints.map((c) => ({
              streamKey: c.stream_key,
              checkpoint: c.checkpoint,
              status: c.status,
              safeErrorCode: c.safe_error_code,
              lastAcceptedAt: c.last_accepted_at,
              schemaHash: (c as any).schema_hash ?? null,
            })),
            instructions: {
              mode: source.status === 'paused' ? 'paused' : 'sync',
              requiresSnapshot: checkpoints.length === 0,
              supportsCdc: true,
            },
          },
        },
        'Connector work retrieved',
      );
    } catch (error) {
      this.logger.error('Get connector work failed', error);
      return ResponseBuilder.internalError('Failed to get connector work');
    }
  }
}
