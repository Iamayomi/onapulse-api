import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { AuditAction, AuditResourceType, ConnectorStatus } from '@/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { ResponseBuilder, createNotFoundError } from '@/common/responses';
import { RecordAuditEventUseCase } from '@/domain/audit/use-cases/record-audit-event.usecase';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { ConnectorInstanceRepository } from '@/infrastructure/database/connector-instance/connector-instance.repository';
import { ConnectorRegistrationResult } from '../interface/data-source.interface';

@Injectable()
export class RegisterConnectorUseCase {
  private readonly logger = new StructuredLogger(RegisterConnectorUseCase.name);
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
  }): Promise<IApiResponse<ConnectorRegistrationResult>> {
    this.logger.entry('Executing RegisterConnectorUseCase', { organizationId: input?.organizationId, dataSourceId: input?.dataSourceId, actorUserId: input?.actorUserId, requestId: input?.requestId });
    try {
      const source = await this.dataSourceRepo.findByIdForOrg(
        input.dataSourceId,
        input.organizationId,
      );
      if (!source)
        return ResponseBuilder.error(createNotFoundError('Data source', 'id'));

      // One-time credential: return plaintext once, store only a hash reference.
      const plain = `oconn_${randomBytes(24).toString('base64url')}`;
      const credentialRef = createHash('sha256').update(plain).digest('hex');

      const connector = await this.connectorRepo.createAndSave({
        organization_id: input.organizationId,
        data_source_id: source.id,
        status: ConnectorStatus.UNPAIRED,
        agent_version: null,
        credential_ref: credentialRef,
        last_heartbeat_at: null,
        revoked_at: null,
      });

      await this.dataSourceRepo.markStatus(source.id, input.organizationId, {
        connector_id: connector.id,
      });

      await this.recordAuditEvent.execute({
        organization_id: input.organizationId,
        actor_user_id: input.actorUserId,
        action: AuditAction.CONNECTOR_REGISTERED,
        resource_type: AuditResourceType.CONNECTOR,
        resource_id: connector.id,
        metadata: { dataSourceId: source.id },
        request_id: input.requestId,
      });

      return ResponseBuilder.success(
        {
          connector: {
            id: connector.id,
            organizationId: connector.organization_id,
            dataSourceId: connector.data_source_id,
            status: connector.status,
            agent_version: connector.agent_version,
            last_heartbeat_at: connector.last_heartbeat_at,
            created_at: connector.created_at,
          },
          connector_credential: plain,
        },
        'Connector registered. Store the credential now; it will not be shown again.',
        201,
      );
    } catch (error) {
      this.logger.error('Register connector failed', error);
      return ResponseBuilder.internalError('Failed to register connector');
    }
  }
}
