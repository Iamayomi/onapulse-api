import { Injectable } from '@nestjs/common';
import { Client } from 'pg';
import {
  DataSourceEngine,
  DataSourceErrorCode,
  DataSourceStatus,
} from '@/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { ResponseBuilder, createNotFoundError } from '@/common/responses';
import { decryptSecret } from '@/common/utils/secret-crypto.util';
import { RecordAuditEventService } from '@/domain/audit/record-audit-event.service';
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
    private readonly audit: RecordAuditEventService,
  ) {}

  async execute(input: {
    organizationId: string;
    dataSourceId: string;
    actorUserId: string;
    requestId?: string;
  }): Promise<IApiResponse<TestDataSourceResult>> {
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
          message: 'Source credential could not be read.',
        },
        'Connection test completed',
      );
    }

    let result: { ok: boolean; safe_error_code: string | null; message: string };
    if (source.engine === DataSourceEngine.MONGODB) {
      result = await this.testMongo(connectionString, source.tls_mode, source.database_name);
    } else if (source.engine === DataSourceEngine.MYSQL) {
      result = await this.testMysql(connectionString, source.tls_mode);
    } else if (source.engine === DataSourceEngine.MSSQL) {
      result = await this.testMssql(connectionString, source.tls_mode);
    } else {
      result = await this.testPostgres(connectionString, source.tls_mode);
    }

    const updated = await this.dataSourceRepo.markStatus(
      source.id,
      input.organizationId,
      {
        status: result.ok
          ? DataSourceStatus.CONNECTED
          : DataSourceStatus.FAILED,
        last_tested_at: new Date(),
        last_connected_at: result.ok
          ? new Date()
          : (source.last_connected_at ?? null),
        safe_error_code: result.safe_error_code,
      },
    );

    await this.audit.record({
      organization_id: input.organizationId,
      actor_user_id: input.actorUserId,
      action: 'data_source.connection_tested',
      resource_type: 'data_source',
      resource_id: source.id,
      metadata: {
        ok: result.ok,
        safe_error_code: result.safe_error_code,
        engine: source.engine,
      },
      request_id: input.requestId,
    });

    return ResponseBuilder.success(
      {
        source: toSafeDataSourceView(updated ?? source),
        ok: result.ok,
        safe_error_code: result.safe_error_code,
        message: result.message,
      },
      'Connection test completed',
    );
  }

  private async testPostgres(
    connectionString: string,
    tlsMode: string,
  ): Promise<{ ok: boolean; safe_error_code: string | null; message: string }> {
    const ssl = tlsMode === 'disable' ? false : { rejectUnauthorized: true };
    const client = new Client({
      connectionString,
      ssl,
      connectionTimeoutMillis: 8000,
      statement_timeout: 8000,
    });
    try {
      await client.connect();
      const versionRes = await client.query(
        "SELECT current_setting('server_version_num') AS v",
      );
      const versionNum = Number(versionRes.rows?.[0]?.v ?? 0);
      if (!Number.isFinite(versionNum) || versionNum < 120000) {
        return {
          ok: false,
          safe_error_code: DataSourceErrorCode.UNSUPPORTED_VERSION,
          message: 'PostgreSQL version is not supported (12+ required).',
        };
      }

      // Least-privilege / readiness checks (non-destructive).
      const privs = await client.query(
        `SELECT
           has_database_privilege(current_database(), 'CONNECT') AS can_connect,
           has_schema_privilege('public', 'USAGE') AS can_usage_public,
           current_setting('wal_level') AS wal_level,
           current_setting('max_replication_slots') AS max_replication_slots,
           (SELECT rolreplication FROM pg_roles WHERE rolname = current_user) AS rolreplication`,
      );
      const row = privs.rows?.[0] ?? {};
      if (!row.can_connect) {
        return {
          ok: false,
          safe_error_code: DataSourceErrorCode.INSUFFICIENT_PRIVILEGES,
          message: 'Database CONNECT privilege is missing.',
        };
      }

      const walLevel = String(row.wal_level ?? '');
      const maxSlots = Number(row.max_replication_slots ?? 0);
      const canReplicate = row.rolreplication === true || row.rolreplication === 't';
      const cdcReady = walLevel === 'logical' && maxSlots > 0 && canReplicate;

      return {
        ok: true,
        safe_error_code: null,
        message: cdcReady
          ? 'Connection validated successfully. Logical replication prerequisites look ready.'
          : 'Connection validated successfully. CDC readiness warning: logical replication prerequisites are incomplete (requires wal_level=logical, replication role, and available replication slot).',
      };
    } catch (err) {
      return {
        ok: false,
        safe_error_code: this.mapPgError(err, tlsMode),
        message: this.safeMessage(this.mapPgError(err, tlsMode)),
      };
    } finally {
      await client.end().catch(() => undefined);
    }
  }

  private async testMongo(
    connectionString: string,
    tlsMode: string,
    databaseName: string | null,
  ): Promise<{ ok: boolean; safe_error_code: string | null; message: string }> {
    if (tlsMode === 'disable') {
      return {
        ok: false,
        safe_error_code: DataSourceErrorCode.TLS_REQUIRED,
        message: 'A secure TLS connection is required for MongoDB sources.',
      };
    }

    let mongo: any;
    try {
      // Dynamic import so the control plane can compile without a hard mongodb dependency.
      // The NestJS/Mongoose connector process owns full Mongo runtime validation/discovery.
      // @ts-ignore - optional dependency; validated at runtime / in connector image
      mongo = await import('mongodb');
    } catch {
      return {
        ok: false,
        safe_error_code: DataSourceErrorCode.INVALID_CONFIGURATION,
        message:
          'MongoDB driver is not installed in this service. Use the connector to validate MongoDB sources.',
      };
    }

    const client = new mongo.MongoClient(connectionString, {
      serverSelectionTimeoutMS: 8000,
      connectTimeoutMS: 8000,
      tls: true,
    });

    try {
      await client.connect();
      const admin = client.db(databaseName || 'admin');

      // Version / deployment checks.
      const buildInfo = await admin.command({ buildInfo: 1 });
      const version = String(buildInfo?.version ?? '0.0.0');
      const major = Number(version.split('.')[0] ?? 0);
      if (!Number.isFinite(major) || major < 4) {
        return {
          ok: false,
          safe_error_code: DataSourceErrorCode.UNSUPPORTED_VERSION,
          message: 'MongoDB version is not supported (4.0+ required).',
        };
      }

      const hello = await admin
        .command({ hello: 1 })
        .catch(async () => admin.command({ isMaster: 1 }));
      const isReplicaSet = !!hello?.setName || hello?.msg === 'isdbgrid';
      if (!isReplicaSet) {
        return {
          ok: false,
          safe_error_code: DataSourceErrorCode.INVALID_CONFIGURATION,
          message:
            'MongoDB Change Streams require a replica set or sharded cluster.',
        };
      }

      // Least-privilege signal: can run find on the scoped db (non-destructive).
      try {
        const db = client.db(databaseName || undefined);
        await db.command({ listCollections: 1, nameOnly: true });
      } catch (err) {
        const mapped = this.mapMongoError(err);
        if (mapped === DataSourceErrorCode.INSUFFICIENT_PRIVILEGES) {
          return {
            ok: false,
            safe_error_code: mapped,
            message: this.safeMessage(mapped),
          };
        }
        throw err;
      }

      return {
        ok: true,
        safe_error_code: null,
        message: 'Connection validated successfully.',
      };
    } catch (err) {
      const code = this.mapMongoError(err);
      return {
        ok: false,
        safe_error_code: code,
        message: this.safeMessage(code),
      };
    } finally {
      await client.close().catch(() => undefined);
    }
  }

  private mapMongoError(err: unknown): DataSourceErrorCode {
    const msg =
      err instanceof Error
        ? err.message.toLowerCase()
        : String(err).toLowerCase();
    const code =
      typeof err === 'object' && err && 'code' in err
        ? Number((err as any).code)
        : undefined;
    if (
      code === 13 ||
      msg.includes('not authorized') ||
      msg.includes('unauthorized') ||
      msg.includes('requires authentication')
    ) {
      // auth failures are reported safely; 13 is unauthorized.
      if (
        msg.includes('authentication') ||
        msg.includes('auth failed') ||
        code === 18
      )
        return DataSourceErrorCode.INVALID_CREDENTIALS;
      return DataSourceErrorCode.INSUFFICIENT_PRIVILEGES;
    }
    if (
      code === 18 ||
      msg.includes('authentication failed') ||
      msg.includes('bad auth')
    )
      return DataSourceErrorCode.INVALID_CREDENTIALS;
    if (msg.includes('tls') || msg.includes('ssl'))
      return DataSourceErrorCode.TLS_REQUIRED;
    if (
      msg.includes('timeout') ||
      msg.includes('enotfound') ||
      msg.includes('econnrefused') ||
      msg.includes('getaddrinfo') ||
      msg.includes('server selection')
    ) {
      return DataSourceErrorCode.SOURCE_UNREACHABLE;
    }
    return DataSourceErrorCode.SOURCE_UNREACHABLE;
  }


  private async testMysql(
    connectionString: string,
    tlsMode: string,
  ): Promise<{ ok: boolean; safe_error_code: string | null; message: string }> {
    let mysql: any;
    try {
      // @ts-ignore - optional dependency
      mysql = await import('mysql2/promise');
    } catch {
      return {
        ok: false,
        safe_error_code: DataSourceErrorCode.INVALID_CONFIGURATION,
        message: 'MySQL driver is not installed in this service. Install mysql2 to validate MySQL sources.',
      };
    }
    let conn: any;
    try {
      const ssl =
        tlsMode === 'disable'
          ? undefined
          : { rejectUnauthorized: true, minVersion: 'TLSv1.2' };
      conn = await mysql.createConnection({
        uri: connectionString,
        ssl,
        connectTimeout: 8000,
      } as any);
      const [rows] = await conn.query('SELECT VERSION() AS v');
      const version = String((rows as any)?.[0]?.v ?? '0');
      const major = Number(version.split('.')[0] ?? 0);
      if (!Number.isFinite(major) || major < 5) {
        return {
          ok: false,
          safe_error_code: DataSourceErrorCode.UNSUPPORTED_VERSION,
          message: 'MySQL version is not supported.',
        };
      }
      await conn.query('SELECT 1');
      // CDC readiness (binlog) best-effort.
      let cdcMsg = '';
      try {
        const [vars] = await conn.query("SHOW VARIABLES WHERE Variable_name IN ('log_bin','binlog_format','binlog_row_image')");
        const map: Record<string,string> = {};
        for (const r of (vars as any[])) map[String(r.Variable_name)] = String(r.Value);
        const logBin = (map['log_bin'] || '').toUpperCase();
        const fmt = (map['binlog_format'] || '').toUpperCase();
        const ready = (logBin === 'ON' || logBin === '1') && fmt === 'ROW';
        cdcMsg = ready
          ? ' Binlog CDC prerequisites look ready.'
          : ' CDC readiness warning: binlog CDC requires log_bin=ON and binlog_format=ROW.';
      } catch { /* ignore */ }
      return { ok: true, safe_error_code: null, message: 'Connection validated successfully.' + cdcMsg };
    } catch (err) {
      const code = this.mapGenericSqlError(err, tlsMode);
      return { ok: false, safe_error_code: code, message: this.safeMessage(code) };
    } finally {
      await conn?.end?.().catch(() => undefined);
    }
  }

  private async testMssql(
    connectionString: string,
    tlsMode: string,
  ): Promise<{ ok: boolean; safe_error_code: string | null; message: string }> {
    let mssql: any;
    try {
      // @ts-ignore - optional dependency
      mssql = await import('mssql');
    } catch {
      return {
        ok: false,
        safe_error_code: DataSourceErrorCode.INVALID_CONFIGURATION,
        message: 'MSSQL driver is not installed in this service. Install mssql to validate MSSQL sources.',
      };
    }
    let pool: any;
    try {
      const parsed: any = connectionString;
      const config: any = /^(mssql|sqlserver):\/\//i.test(connectionString) || connectionString.includes('Server=')
        ? connectionString
        : connectionString;
      // mssql.connect accepts a connection string or config object
      pool = await mssql.connect(config);
      const res = await pool.request().query("SELECT CAST(SERVERPROPERTY('ProductMajorVersion') AS varchar(20)) AS v");
      const major = Number(res?.recordset?.[0]?.v ?? 0);
      if (Number.isFinite(major) && major > 0 && major < 13) {
        return { ok: false, safe_error_code: DataSourceErrorCode.UNSUPPORTED_VERSION, message: 'SQL Server version is not supported.' };
      }
      // Best-effort TLS validation for connection-string configs.
      if (tlsMode === 'require') {
        try {
          const enc = await pool.request().query("SELECT encrypt_option FROM sys.dm_exec_connections WHERE session_id = @@SPID");
          const encryptOption = String(enc?.recordset?.[0]?.encrypt_option ?? '').toUpperCase();
          if (encryptOption && encryptOption !== 'TRUE' && encryptOption !== 'YES') {
            return { ok: false, safe_error_code: DataSourceErrorCode.TLS_REQUIRED, message: 'A secure TLS connection is required.' };
          }
        } catch {
          // If the login lacks permission to read dm_exec_connections, do not fail the connection test solely for this probe.
        }
      }
      return { ok: true, safe_error_code: null, message: 'Connection validated successfully.' };
    } catch (err) {
      const code = this.mapGenericSqlError(err, tlsMode);
      return { ok: false, safe_error_code: code, message: this.safeMessage(code) };
    } finally {
      await pool?.close?.().catch(() => undefined);
    }
  }

  private mapGenericSqlError(err: unknown, tlsMode: string): DataSourceErrorCode {
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
    if (
      msg.includes('login failed') ||
      msg.includes('authentication failed') ||
      msg.includes('access denied') ||
      msg.includes('password')
    ) {
      return DataSourceErrorCode.INVALID_CREDENTIALS;
    }
    if (msg.includes('permission') || msg.includes('not authorized') || msg.includes('denied')) {
      return DataSourceErrorCode.INSUFFICIENT_PRIVILEGES;
    }
    if (msg.includes('ssl') || msg.includes('tls') || msg.includes('certificate')) {
      return tlsMode === 'disable' ? DataSourceErrorCode.INVALID_CONFIGURATION : DataSourceErrorCode.TLS_REQUIRED;
    }
    if (
      msg.includes('timeout') ||
      msg.includes('enotfound') ||
      msg.includes('econnrefused') ||
      msg.includes('getaddrinfo') ||
      msg.includes('connect')
    ) {
      return DataSourceErrorCode.SOURCE_UNREACHABLE;
    }
    return DataSourceErrorCode.SOURCE_UNREACHABLE;
  }
  private mapPgError(err: unknown, tlsMode: string): DataSourceErrorCode {
    const code =
      typeof err === 'object' && err && 'code' in err
        ? String((err as any).code)
        : '';
    const msg =
      err instanceof Error
        ? err.message.toLowerCase()
        : String(err).toLowerCase();

    if (code === '28P01' || msg.includes('password authentication failed'))
      return DataSourceErrorCode.INVALID_CREDENTIALS;
    if (code === '42501' || msg.includes('permission denied'))
      return DataSourceErrorCode.INSUFFICIENT_PRIVILEGES;
    if (msg.includes('ssl') || msg.includes('tls'))
      return tlsMode === 'disable'
        ? DataSourceErrorCode.INVALID_CONFIGURATION
        : DataSourceErrorCode.TLS_REQUIRED;
    if (
      code === 'ENOTFOUND' ||
      code === 'ECONNREFUSED' ||
      code === 'ETIMEDOUT' ||
      msg.includes('timeout') ||
      msg.includes('connect')
    )
      return DataSourceErrorCode.SOURCE_UNREACHABLE;
    return DataSourceErrorCode.SOURCE_UNREACHABLE;
  }

  private safeMessage(code: DataSourceErrorCode): string {
    switch (code) {
      case DataSourceErrorCode.INVALID_CREDENTIALS:
        return 'Authentication failed. Check the configured credentials.';
      case DataSourceErrorCode.INSUFFICIENT_PRIVILEGES:
        return 'The configured database user is missing required privileges.';
      case DataSourceErrorCode.TLS_REQUIRED:
        return 'A secure TLS connection is required.';
      case DataSourceErrorCode.UNSUPPORTED_VERSION:
        return 'PostgreSQL version is not supported.';
      case DataSourceErrorCode.INVALID_CONFIGURATION:
        return 'The data source configuration is invalid.';
      default:
        return 'The data source could not be reached.';
    }
  }
}
