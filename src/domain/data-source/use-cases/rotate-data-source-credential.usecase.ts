import { Injectable } from '@nestjs/common';
import { DataSourceStatus } from '@/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import {
  ResponseBuilder,
  createInvalidError,
  createNotFoundError,
} from '@/common/responses';
import { encryptSecret } from '@/common/utils/secret-crypto.util';
import { AuditAction, AuditResourceType } from '@/common';
import { RecordAuditEventUseCase } from '@/domain/audit/use-cases/record-audit-event.usecase';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { SourceCredentialRepository } from '@/infrastructure/database/source-credential/source-credential.repository';
import { toSafeDataSourceView } from '../data-source.mapper';
import { DataSourceSafeView } from '../interface/data-source.interface';

@Injectable()
export class RotateDataSourceCredentialUseCase {
  private readonly logger = new StructuredLogger(
    RotateDataSourceCredentialUseCase.name,
  );

  constructor(
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly credentialRepo: SourceCredentialRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: {
    organizationId: string;
    dataSourceId: string;
    actorUserId: string;
    credential: string;
    requestId?: string;
  }): Promise<IApiResponse<{ source: DataSourceSafeView }>> {
    this.logger.entry('Executing RotateDataSourceCredentialUseCase', { organizationId: input?.organizationId, dataSourceId: input?.dataSourceId, actorUserId: input?.actorUserId, requestId: input?.requestId });
    try {
      if (!input.credential || !input.credential.trim()) {
        return ResponseBuilder.error(createInvalidError('credential'));
      }
      const source = await this.dataSourceRepo.findByIdForOrg(
        input.dataSourceId,
        input.organizationId,
      );
      if (!source)
        return ResponseBuilder.error(createNotFoundError('Data source', 'id'));

      const encrypted = encryptSecret(input.credential.trim());
      const saved = await this.credentialRepo.createAndSave({
        organization_id: input.organizationId,
        key_version: encrypted.keyVersion,
        encrypted_value: encrypted.ciphertext,
        rotated_at: new Date(),
        revoked_at: null,
      });

      // Revoke old credential reference (kept row for audit/history; value never exposed).
      if (source.credential_secret_ref) {
        const old = await this.credentialRepo.findActiveById(
          source.credential_secret_ref,
          input.organizationId,
        );
        if (old && !old.revoked_at) {
          await this.credentialRepo.update(old.id, { revoked_at: new Date() });
        }
      }

      const updated = await this.dataSourceRepo.markStatus(
        source.id,
        input.organizationId,
        {
          credential_secret_ref: saved.id,
          status: DataSourceStatus.PENDING,
          safe_error_code: null,
        },
      );

      await this.recordAuditEvent.execute({
        organization_id: input.organizationId,
        actor_user_id: input.actorUserId,
        action: AuditAction.DATA_SOURCE_CREDENTIAL_ROTATED,
        resource_type: AuditResourceType.DATA_SOURCE,
        resource_id: source.id,
        metadata: { key_version: encrypted.keyVersion },
        request_id: input.requestId,
      });

      return ResponseBuilder.success(
        { source: toSafeDataSourceView(updated ?? source) },
        'Data source credential rotated',
      );
    } catch (error) {
      this.logger.error('Rotate data source credential failed', error);
      return ResponseBuilder.internalError(
        'Failed to rotate data source credential',
      );
    }
  }
}
