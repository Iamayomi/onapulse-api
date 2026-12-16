import { Injectable } from '@nestjs/common';
import { Client } from 'pg';
import { MongoClient } from 'mongodb';
import * as mysql from 'mysql2/promise';
import * as mssql from 'mssql';
import {
  AuditAction,
  AuditResourceType,
  DataSourceEngine,
  DataSourceErrorCode,
  DataSourceStatus,
  DataSourceTlsMode,
} from '@/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { ResponseBuilder, createNotFoundError } from '@/common/responses';
import { decryptSecret } from '@/common/utils/secret-crypto.util';
import { RecordAuditEventUseCase } from '@/domain/audit/use-cases/record-audit-event.usecase';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { SourceCredentialRepository } from '@/infrastructure/database/source-credential/source-credential.repository';
import { toSafeDataSourceView } from '../data-source.mapper';
import { TestDataSourceResult } from '../interface/data-source.interface';

@Injectable()
export class TestDataSourceConnectionUseCase {
  private readonly logger = new StructuredLogger(
    TestDataSourceConnectionUseCase.name,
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
    requestId?: string;
  }): Promise<IApiResponse<TestDataSourceResult>> {
    this.logger.entry('Executing TestDataSourceConnectionUseCase', { organizationId: input?.organizationId, dataSourceId: input?.dataSourceId, actorUserId: input?.actorUserId, requestId: input?.requestId });
    const source = await this.dataSourceRepo.findByIdForOrg(
      input.dataSourceId,
      input.organizationId,
    );
    if (!source)
      return ResponseBuilder.error(createNotFoundError('Data source', 'id'));

    const supported = [
      DataSourceEngine.POSTGRESQL,
      DataSourceEngine.MONGODB,
      DataSourceEngine.MYSQL,
      DataSourceEngine.MSSQL,
    ];
    if (!supported.includes(source.engine)) {
      return ResponseBuilder.error(createNotFoundError('Data source', 'id'));
    }

    if (!source.credential_secret_ref) {
      const updated = await this.dataSourceRepo.markStatus(
        source.id,
        input.organizationId,
        {
          status: DataSourceStatus.FAILED,
          last_tested_at: new Date(),
          safe_error_code: DataSourceErrorCode.INVALID_CONFIGURATION,
        },
      );
      return ResponseBuilder.success(
        {
          source: toSafeDataSourceView(updated ?? source),
          ok: false,
          safe_error_code: DataSourceErrorCode.INVALID_CONFIGURATION,
          message: 'No credential configured for this data source.',
        },
        'Connection test completed',
      );
    }

    await this.dataSourceRepo.markStatus(source.id, input.organizationId, {
      status: DataSourceStatus.TESTING,
      last_tested_at: new Date(),
      safe_error_code: null,
    });

    const credential = await this.credentialRepo.findActiveById(
      source.credential_secret_ref,
      input.organizationId,
    );
    if (!credential || credential.revoked_at) {
      const updated = await this.dataSourceRepo.markStatus(
        source.id,
        input.organizationId,
        {
          status: DataSourceStatus.FAILED,
          last_tested_at: new Date(),
          safe_error_code: DataSourceErrorCode.INVALID_CREDENTIALS,
        },
      );
      return ResponseBuilder.success(
        {
          source: toSafeDataSourceView(updated ?? source),
          ok: false,
          safe_error_code: DataSourceErrorCode.INVALID_CREDENTIALS,
          message: 'Source credential is missing or revoked.',
        },
        'Connection test completed',
      );
    }

    let connectionString: string;
    try {
      connectionString = decryptSecret(credential.encrypted_value);
    } catch (err) {
      this.logger.error('Failed to decrypt source credential', err);
      const updated = await this.dataSourceRepo.markStatus(
        source.id,
        input.organizationId,
        {
          status: DataSourceStatus.FAILED,
          last_tested_at: new Date(),
          safe_error_code: DataSourceErrorCode.INVALID_CONFIGURATION,
        },
      );
      return ResponseBuilder.success(
        {
          source: toSafeDataSourceView(updated ?? source),
          ok: false,
          safe_error_code: DataSourceErrorCode.INVALID_CONFIGURATION,
          message: 'Source credential could not be decrypted.',
        },
        'Connection test completed',
      );
    }

    const testResult =
      source.engine === DataSourceEngine.POSTGRESQL
        ? await this.testPostgres(connectionString, source.tls_mode)
        : source.engine === DataSourceEngine.MONGODB
          ? await this.testMongo(
              connectionString,
              source.tls_mode,
              source.source_config as Record<string, unknown> | null,
            )
          : source.engine === DataSourceEngine.MYSQL
            ? await this.testMysql(connectionString, source.tls_mode)
            : await this.testMssql(connectionString, source.tls_mode);

    const now = new Date();
    const updated = await this.dataSourceRepo.markStatus(
      source.id,
      input.organizationId,
      {
        status: testResult.ok
          ? DataSourceStatus.CONNECTED
          : DataSourceStatus.FAILED,
        last_tested_at: now,
        last_connected_at: testResult.ok ? now : source.last_connected_at,
        safe_error_code: testResult.safe_error_code,
      },
    );

    await this.recordAuditEvent.execute({
      organization_id: input.organizationId,
      actor_user_id: input.actorUserId,
      action: AuditAction.DATA_SOURCE_CONNECTION_TESTED,
      resource_type: AuditResourceType.DATA_SOURCE,
      resource_id: source.id,
      metadata: {
        ok: testResult.ok,
        safe_error_code: testResult.safe_error_code,
        engine: source.engine,
      },
      request_id: input.requestId,
    });

    return ResponseBuilder.success(
      {
        source: toSafeDataSourceView(updated ?? source),
        ok: testResult.ok,
        safe_error_code: testResult.safe_error_code,
        message: testResult.message,
      },
      'Connection test completed',
    );
  }

  private async testPostgres(
    connectionString: string,
    tlsMode: string,
  ): Promise<{ ok: boolean; safe_error_code: string | null; message: string }> {
    const ssl =
      tlsMode === DataSourceTlsMode.DISABLE
        ? false
        : { rejectUnauthorized: true };
    const client = new Client({
      connectionString,
      ssl,
      connectionTimeoutMillis: 8000,
      statement_timeout: 8000,
    });
    try {
      await client.connect();
      const ident = await client.query<{
        current_user: string;
        server_version: string;
        ssl: boolean;
      }>(
        `SELECT current_user,
                current_setting('server_version') AS server_version,
                COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()), false) AS ssl`,
      );
      const row = ident.rows[0];
      if (tlsMode !== DataSourceTlsMode.DISABLE && row && row.ssl !== true) {
        return {
          ok: false,
          safe_error_code: DataSourceErrorCode.TLS_REQUIRED,
          message: 'A secure TLS connection is required.',
        };
      }

      const repl = await client.query<{ setting: string }>(
        `SELECT setting FROM pg_settings WHERE name = 'wal_level'`,
      );
      const walLevel = repl.rows[0]?.setting ?? 'unknown';
      const canReplicate = await client.query<{ rolreplication: boolean }>(
        `SELECT rolreplication FROM pg_roles WHERE rolname = current_user`,
      );
      const rolreplication = canReplicate.rows[0]?.rolreplication ?? false;
      // No secrets, no host details in the message.
      const readiness =
        walLevel === 'logical' && rolreplication
          ? 'logical-replication prerequisites look OK'
          : 'logical-replication prerequisites need attention (wal_level/replication role)';

      this.logger.info('Data source connection test ok', {
        server_version: row?.server_version,
        wal_level: walLevel,
        replication_role: rolreplication,
      });

      return {
        ok: true,
        safe_error_code: null,
        message: `Connection successful (PostgreSQL ${row?.server_version ?? 'unknown'}; ${readiness}).`,
      };
    } catch (err) {
      return this.mapPgError(err);
    } finally {
      await client.end().catch(() => undefined);
    }
  }

  private async testMongo(
    connectionString: string,
    tlsMode: string,
    sourceConfig: Record<string, unknown> | null,
  ): Promise<{ ok: boolean; safe_error_code: string | null; message: string }> {
    if (tlsMode === DataSourceTlsMode.DISABLE) {
      return {
        ok: false,
        safe_error_code: DataSourceErrorCode.TLS_REQUIRED,
        message: 'A secure TLS connection is required for MongoDB sources.',
      };
    }

    const client = new MongoClient(connectionString, {
      serverSelectionTimeoutMS: 8000,
      tls: true,
    });

    try {
      await client.connect();
      const admin = client.db().admin();
      const hello = await admin.command({ hello: 1 });
      const build = await admin.command({ buildInfo: 1 }).catch(() => null);

      const isReplicaSet = !!hello?.setName || !!hello?.hosts;
      const isMongos = hello?.msg === 'isdbgrid';
      const version = String(build?.version ?? 'unknown');
      const major = Number(version.split('.')[0] || 0);
      const minVersionOk = Number.isFinite(major) ? major >= 5 : true;

      if (!minVersionOk) {
        return {
          ok: false,
          safe_error_code: DataSourceErrorCode.UNSUPPORTED_VERSION,
          message: `MongoDB version ${version} is not supported (minimum 5.x).`,
        };
      }

      if (!isReplicaSet && !isMongos) {
        return {
          ok: false,
          safe_error_code: DataSourceErrorCode.SOURCE_NOT_READY_FOR_CDC,
          message:
            'MongoDB is reachable, but CDC requires a replica set or sharded cluster (change streams).',
        };
      }

      const requestedDb =
        typeof sourceConfig?.database === 'string' && sourceConfig.database
          ? sourceConfig.database
          : null;
      if (requestedDb) {
        // Validate configured database is accessible without returning data.
        await client.db(requestedDb).command({ ping: 1 });
      }

      this.logger.info('Mongo data source connection test ok', {
        version,
        replicaSet: !!hello?.setName,
        mongos: isMongos,
      });

      return {
        ok: true,
        safe_error_code: null,
        message: `Connection successful (MongoDB ${version}; ${isMongos ? 'sharded' : 'replica set'} change streams available).`,
      };
    } catch (err) {
      return this.mapMongoError(err);
    } finally {
      await client.close().catch(() => undefined);
    }
  }

  private mapMongoError(err: unknown): {
    ok: false;
    safe_error_code: string;
    message: string;
  } {
    const anyErr = err as { code?: number | string; message?: string; name?: string } | null;
    const code = anyErr?.code;
    const msg = (anyErr?.message || '').toLowerCase();

    let safe = DataSourceErrorCode.SOURCE_UNREACHABLE;
    if (code === 18 || code === 8000 || msg.includes('authentication failed') || msg.includes('auth')) {
      safe = DataSourceErrorCode.INVALID_CREDENTIALS;
    } else if (code === 13 || msg.includes('not authorized') || msg.includes('unauthorized')) {
      safe = DataSourceErrorCode.INSUFFICIENT_PRIVILEGES;
    } else if (msg.includes('tls') || msg.includes('ssl')) {
      safe = DataSourceErrorCode.TLS_REQUIRED;
    } else if (msg.includes('timeout') || msg.includes('enetunreach') || msg.includes('econn')) {
      safe = DataSourceErrorCode.SOURCE_UNREACHABLE;
    }

    return { ok: false, safe_error_code: safe, message: this.safeMessage(safe) };
  }

  private async testMysql(
    connectionString: string,
    tlsMode: string,
  ): Promise<{ ok: boolean; safe_error_code: string | null; message: string }> {
    try {
      const ssl =
        tlsMode === DataSourceTlsMode.DISABLE
          ? undefined
          : { rejectUnauthorized: true, minVersion: 'TLSv1.2' };
      const conn = await mysql.createConnection({
        uri: connectionString,
        ssl,
        connectTimeout: 8000,
      } as any);
      try {
        const [versionRows] = (await conn.query(
          'SELECT VERSION() as version',
        )) as any;
        const version = String(versionRows?.[0]?.version ?? 'unknown');
        const [varsRows] = (await conn.query(
          "SHOW VARIABLES WHERE Variable_name IN ('log_bin','binlog_format','binlog_row_image')",
        )) as any;
        const vars = new Map<string, string>(
          (varsRows || []).map((r: any) => [
            String(r.Variable_name),
            String(r.Value),
          ]),
        );
        const logBin = (vars.get('log_bin') || '').toLowerCase() === 'on';
        const format = (vars.get('binlog_format') || '').toLowerCase();
        const rowImage = (vars.get('binlog_row_image') || '').toLowerCase();
        const cdcReady = logBin && (format === 'row' || format === '');
        if (!cdcReady) {
          return {
            ok: false,
            safe_error_code: DataSourceErrorCode.SOURCE_NOT_READY_FOR_CDC,
            message: `MySQL ${version} reachable, but binlog CDC prerequisites are not met (ROW/binlog).`,
          };
        }
        return {
          ok: true,
          safe_error_code: null,
          message: `Connection successful (MySQL ${version}; binlog ${format || 'row'}${rowImage ? `/${rowImage}` : ''} ready).`,
        };
      } finally {
        await conn.end().catch(() => undefined);
      }
    } catch (err) {
      return this.mapGenericError(err);
    }
  }

  private async testMssql(
    connectionString: string,
    tlsMode: string,
  ): Promise<{ ok: boolean; safe_error_code: string | null; message: string }> {
    try {
      // Best-effort TLS validation for connection-string configs.
      const lower = connectionString.toLowerCase();
      const encryptOff =
        lower.includes('encrypt=false') || lower.includes('encrypt=no');
      if (tlsMode !== DataSourceTlsMode.DISABLE && encryptOff) {
        return {
          ok: false,
          safe_error_code: DataSourceErrorCode.TLS_REQUIRED,
          message: 'A secure TLS connection is required.',
        };
      }
      const pool = await mssql.connect(connectionString as any);
      try {
        const ver = await pool
          .request()
          .query(
            'SELECT SERVERPROPERTY(\'ProductVersion\') as version, SERVERPROPERTY(\'Edition\') as edition',
          );
        const row = (ver.recordset || [])[0] as any;
        const version = String(row?.version ?? 'unknown');
        const edition = String(row?.edition ?? 'unknown');

        // CDC readiness signal (best-effort; may require permissions).
        let cdcEnabled: boolean | null = null;
        try {
          const cdc = await pool
            .request()
            .query('SELECT is_cdc_enabled FROM sys.databases WHERE name = DB_NAME()');
          const cdcRow = (cdc.recordset || [])[0] as any;
          if (cdcRow && cdcRow.is_cdc_enabled !== undefined) cdcEnabled = !!cdcRow.is_cdc_enabled;
        } catch {
          cdcEnabled = null;
        }

        if (cdcEnabled === false) {
          return {
            ok: true,
            safe_error_code: null,
            message: `Connection successful (SQL Server ${version}; ${edition}). CDC is not enabled on this database yet.`,
          };
        }

        return {
          ok: true,
          safe_error_code: null,
          message: `Connection successful (SQL Server ${version}; ${edition}${cdcEnabled === true ? '; CDC enabled' : ''}).`,
        };
      } finally {
        await pool.close().catch(() => undefined);
      }
    } catch (err) {
      return this.mapGenericError(err);
    }
  }

  private mapGenericError(err: unknown): { ok: false; safe_error_code: string; message: string } {
    const e = err as any;
    const msg = String(e?.message || e || '').toLowerCase();
    const code = String(e?.code || '');
    let safe = DataSourceErrorCode.SOURCE_UNREACHABLE;
    if (code === 'EAUTH' || msg.includes('authentication') || msg.includes('login failed') || msg.includes('password')) {
      safe = DataSourceErrorCode.INVALID_CREDENTIALS;
    } else if (msg.includes('tls') || msg.includes('ssl') || msg.includes('certificate')) {
      safe = DataSourceErrorCode.TLS_REQUIRED;
    } else if (msg.includes('permission') || msg.includes('denied')) {
      safe = DataSourceErrorCode.INSUFFICIENT_PRIVILEGES;
    } else if (msg.includes('timeout') || msg.includes('econn') || msg.includes('getaddrinfo')) {
      safe = DataSourceErrorCode.SOURCE_UNREACHABLE;
    }
    return { ok: false, safe_error_code: safe, message: this.safeMessage(safe) };
  }

  private mapPgError(err: unknown): {
    ok: false;
    safe_error_code: string;
    message: string;
  } {
    const code = (err as { code?: string } | null)?.code ?? '';
    const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase();
    let safe: DataSourceErrorCode = DataSourceErrorCode.SOURCE_UNREACHABLE;
    if (code === '28P01')
      safe = DataSourceErrorCode.INVALID_CREDENTIALS; // invalid_password
    else if (code === '42501')
      safe = DataSourceErrorCode.INSUFFICIENT_PRIVILEGES; // insufficient_privilege
    else if (
      code === '28000' ||
      code === '08P01' ||
      msg.includes('no pg_hba.conf entry')
    )
      safe = DataSourceErrorCode.TLS_REQUIRED;
    else if (code === '3D000' || code === 'ENOTFOUND' || code === 'ECONNREFUSED' || code === 'ETIMEDOUT')
      safe = DataSourceErrorCode.SOURCE_UNREACHABLE;
    else if (msg.includes('ssl') || msg.includes('tls'))
      safe = DataSourceErrorCode.TLS_REQUIRED;

    return { ok: false, safe_error_code: safe, message: this.safeMessage(safe) };
  }

  private safeMessage(code: DataSourceErrorCode): string {
    switch (code) {
      case DataSourceErrorCode.INVALID_CREDENTIALS:
        return 'Authentication failed. Check the configured credential.';
      case DataSourceErrorCode.INSUFFICIENT_PRIVILEGES:
        return 'Connected, but the database role lacks required privileges.';
      case DataSourceErrorCode.TLS_REQUIRED:
        return 'A secure TLS connection is required.';
      case DataSourceErrorCode.SOURCE_UNREACHABLE:
        return 'The data source could not be reached.';
      default:
        return 'Connection test failed.';
    }
  }
}
