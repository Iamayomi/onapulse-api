import { Injectable } from '@nestjs/common';
import { ConnectorStatus, DataSourceStatus } from '@/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import {
  createUnauthenticatedError,
  ResponseBuilder,
} from '@/common/responses';
import {
  hashConnectorCredential,
  safeEqualHex,
} from '@/common/utils/connector-auth.util';
import { ConnectorInstanceRepository } from '@/infrastructure/database/connector-instance/connector-instance.repository';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';

@Injectable()
export class ConnectorHeartbeatUseCase {
  private readonly logger = new StructuredLogger(
    ConnectorHeartbeatUseCase.name,
  );
  constructor(
    private readonly connectorRepo: ConnectorInstanceRepository,
    private readonly dataSourceRepo: DataSourceRepository,
  ) {}

  async execute(input: {
    connectorId: string;
    connectorCredential: string;
    agentVersion?: string;
    capabilities?: Record<string, unknown>;
    lastErrorCode?: string | null;
  }): Promise<
    IApiResponse<{
      sourceId: string;
      organizationId: string;
    }>
  > {
    this.logger.entry('Executing ConnectorHeartbeatUseCase', { connectorId: input?.connectorId, agentVersion: input?.agentVersion });
    try {
      // Lookup by id then constant-time compare hash (never compare plaintext).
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

      await this.connectorRepo.touchHeartbeat(connector.id, {
        status: ConnectorStatus.ONLINE,
        agent_version: input.agentVersion ?? connector.agent_version,
        last_heartbeat_at: new Date(),
        last_error_code: input.lastErrorCode ?? null,
        capabilities: input.capabilities ?? connector.capabilities ?? {},
      } as any);

      // Mark source connected if it was pending/testing.
      const source = await this.dataSourceRepo.findByIdForOrg(
        connector.data_source_id,
        connector.organization_id,
      );
      if (
        source &&
        (source.status === DataSourceStatus.PENDING ||
          source.status === DataSourceStatus.TESTING ||
          source.status === DataSourceStatus.FAILED)
      ) {
        await this.dataSourceRepo.markStatus(
          source.id,
          connector.organization_id,
          {
            status: DataSourceStatus.CONNECTED,
            safe_error_code: null,
            last_connected_at: new Date(),
          },
        );
      }

      return ResponseBuilder.success(
        {
          accepted: true,
          sourceId: connector.data_source_id,
          organizationId: connector.organization_id,
        },
        'Heartbeat accepted',
      );
    } catch (error) {
      this.logger.error('Connector heartbeat failed', error);
      return ResponseBuilder.internalError('Failed to process heartbeat');
    }
  }
}
