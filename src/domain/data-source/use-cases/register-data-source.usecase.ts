import { Injectable } from '@nestjs/common';
import {
  AuditAction,
  AuditResourceType,
  DataSourceConnectionMode,
  DataSourceEngine,
  DataSourceStatus,
  DataSourceTlsMode,
} from '@/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import {
  ResponseBuilder,
  createConflictError,
  createInvalidError,
} from '@/common/responses';
import { encryptSecret } from '@/common/utils/secret-crypto.util';
import { RecordAuditEventUseCase } from '@/domain/audit/use-cases/record-audit-event.usecase';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { SourceCredentialRepository } from '@/infrastructure/database/source-credential/source-credential.repository';
import { toSafeDataSourceView } from '../data-source.mapper';
import {
  DataSourceSafeView,
  RegisterDataSourceInput,
} from '../interface/data-source.interface';

@Injectable()
export class RegisterDataSourceUseCase {
  private readonly logger = new StructuredLogger(
    RegisterDataSourceUseCase.name,
  );

  constructor(
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly credentialRepo: SourceCredentialRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(
    input: RegisterDataSourceInput,
  ): Promise<IApiResponse<{ source: DataSourceSafeView }>> {
    this.logger.entry('Executing RegisterDataSourceUseCase', { organizationId: input.organizationId, actorUserId: input.actorUserId, engine: input.engine, tlsMode: input.tls_mode });
    try {
      const name = input.name?.trim();
      if (!name) return ResponseBuilder.error(createInvalidError('name', 'Name is required'));

      const supported = [
        DataSourceEngine.POSTGRESQL,
        DataSourceEngine.MONGODB,
        DataSourceEngine.MYSQL,
        DataSourceEngine.MSSQL,
      ];
      if (!supported.includes(input.engine)) {
        return ResponseBuilder.error(
          createInvalidError('engine', 'Unsupported data source engine'),
        );
      }

      if (input.engine === DataSourceEngine.MONGODB) {
        if (!input.credential || !input.credential.trim()) {
          return ResponseBuilder.error(createInvalidError('credential', 'Credential is required for this data source engine'));
        }
        if (input.tls_mode === DataSourceTlsMode.DISABLE) {
          return ResponseBuilder.error(
            createInvalidError(
              'tls_mode',
              'TLS is required for MongoDB sources',
            ),
          );
        }
      }

      if (
        (input.engine === DataSourceEngine.MYSQL ||
          input.engine === DataSourceEngine.MSSQL) &&
        (!input.credential || !input.credential.trim())
      ) {
        return ResponseBuilder.error(createInvalidError('credential', 'Credential is required for this data source engine'));
      }

      const exists = await this.dataSourceRepo.existsActiveName(
        input.organizationId,
        name,
      );
      if (exists) {
        return ResponseBuilder.error(
          createConflictError('A data source with this name already exists'),
        );
      }

      const tlsMode = input.tls_mode === DataSourceTlsMode.DISABLE ? DataSourceTlsMode.DISABLE : DataSourceTlsMode.REQUIRE;
      let credentialSecretRef: string | null = null;

      if (input.credential && input.credential.trim()) {
        const encrypted = encryptSecret(input.credential.trim());
        const saved = await this.credentialRepo.createAndSave({
          organization_id: input.organizationId,
          key_version: encrypted.keyVersion,
          encrypted_value: encrypted.ciphertext,
          rotated_at: null,
          revoked_at: null,
        });
        credentialSecretRef = saved.id;
      }

      const source = await this.dataSourceRepo.createAndSave({
        organization_id: input.organizationId,
        name,
        engine: input.engine,
        connection_mode:
          input.connection_mode ?? DataSourceConnectionMode.CONNECTOR_AGENT,
        status: DataSourceStatus.PENDING,
        host: input.host ?? null,
        port: input.port ?? null,
        database_name: input.database_name ?? null,
        tls_mode: tlsMode,
        credential_secret_ref: credentialSecretRef,
        source_config: this.sanitizeConfig(input.source_config, input.engine),
        connector_id: null,
        last_tested_at: null,
        last_connected_at: null,
        safe_error_code: null,
        created_by: input.actorUserId,
      });

      await this.recordAuditEvent.execute({
        organization_id: input.organizationId,
        actor_user_id: input.actorUserId,
        action: AuditAction.DATA_SOURCE_CREATED,
        resource_type: AuditResourceType.DATA_SOURCE,
        resource_id: source.id,
        metadata: {
          name,
          engine: input.engine,
          connection_mode: source.connection_mode,
          tls_mode: tlsMode,
          has_credential: !!credentialSecretRef,
        },
        request_id: input.requestId,
      });

      this.logger.info('Data source registered', {
        organizationId: input.organizationId,
        dataSourceId: source.id,
        engine: input.engine,
      });

      return ResponseBuilder.success(
        { source: toSafeDataSourceView(source) },
        'Data source registered',
        201,
      );
    } catch (error) {
      this.logger.error('Register data source failed', error);
      return ResponseBuilder.internalError('Failed to register data source');
    }
  }

  private sanitizeConfig(
    config?: Record<string, unknown>,
    engine?: DataSourceEngine,
  ): Record<string, unknown> {
    if (!config || typeof config !== 'object') {
      return engine === DataSourceEngine.MONGODB
        ? { configVersion: 1, changeStreamScope: 'database', tlsRequired: true }
        : { configVersion: 1 };
    }
    const secretKey =
      /(password|secret|credential|token|connection.?string|uri)/i;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(config)) {
      if (secretKey.test(k)) continue;
      out[k] = v;
    }
    if (!('configVersion' in out)) out.configVersion = 1;
    if (engine === DataSourceEngine.MONGODB) {
      if (!('changeStreamScope' in out)) out.changeStreamScope = 'database';
      if (!('tlsRequired' in out)) out.tlsRequired = true;
    }
    return out;
  }
}
