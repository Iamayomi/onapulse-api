import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { Client } from 'pg';
import { DataSourceEngine, DataSourceErrorCode, DataSourceStatus } from '@/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { ResponseBuilder, createNotFoundError } from '@/common/responses';
import { decryptSecret } from '@/common/utils/secret-crypto.util';
import { RecordAuditEventService } from '@/domain/audit/record-audit-event.service';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { SourceCredentialRepository } from '@/infrastructure/database/source-credential/source-credential.repository';
import { DataSourceSelectionRepository } from '@/infrastructure/database/data-source-selection/data-source-selection.repository';

export interface DiscoveredColumn {
  name: string;
  dataType: string;
  isNullable: boolean;
}
export interface DiscoveredTable {
  schema: string;
  name: string;
  columns: DiscoveredColumn[];
}

@Injectable()
export class DiscoverDataSourceSchemaUseCase {
  private readonly logger = new StructuredLogger(
    DiscoverDataSourceSchemaUseCase.name,
  );

  constructor(
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly credentialRepo: SourceCredentialRepository,
    private readonly selectionRepo: DataSourceSelectionRepository,
    private readonly audit: RecordAuditEventService,
  ) {}

  async execute(input: {
    organizationId: string;
    dataSourceId: string;
    actorUserId: string;
    requestId?: string;
  }): Promise<
    IApiResponse<{ tables: DiscoveredTable[]; lastDiscoveredAt: Date }>
  > {
    const source = await this.dataSourceRepo.findByIdForOrg(
      input.dataSourceId,
      input.organizationId,
    );
    if (!source)
      return ResponseBuilder.error(createNotFoundError('Data source', 'id'));

    if (source.engine === DataSourceEngine.MONGODB) {
      return ResponseBuilder.error({
        code: 'DISCOVERY_NOT_AVAILABLE',
        type: 'INVALID_OPERATION',
        message:
          'MongoDB schema discovery is handled by the connector agent. Use the connector discovery flow.',
        timestamp: new Date(),
      } as any);
    }

    if (!source.credential_secret_ref) {
      return ResponseBuilder.error({
        code: DataSourceErrorCode.INVALID_CONFIGURATION,
        type: 'INVALID_OPERATION',
        message: 'No credential configured for this data source.',
        timestamp: new Date(),
      } as any);
    }

    const credential = await this.credentialRepo.findActiveById(
      source.credential_secret_ref,
      input.organizationId,
    );
    if (!credential || credential.revoked_at) {
      return ResponseBuilder.error({
        code: DataSourceErrorCode.INVALID_CREDENTIALS,
        type: 'INVALID_OPERATION',
        message: 'Source credential is missing or revoked.',
        timestamp: new Date(),
      } as any);
    }

    let connectionString: string;
    try {
      connectionString = decryptSecret(credential.encrypted_value);
    } catch (err) {
      this.logger.error(
        'Failed to decrypt source credential for discovery',
        err,
      );
      return ResponseBuilder.internalError(
        'Source credential could not be read.',
      );
    }

    let tables: DiscoveredTable[];
    try {
      if (source.engine === DataSourceEngine.MYSQL) {
        tables = await this.discoverMysql(connectionString, source.tls_mode);
      } else if (source.engine === DataSourceEngine.MSSQL) {
        tables = await this.discoverMssql(connectionString, source.tls_mode);
      } else {
        tables = await this.discoverPostgres(connectionString, source.tls_mode);
      }
    } catch (err) {
      this.logger.warn('Postgres schema discovery failed', {
        dataSourceId: source.id,
        error: err instanceof Error ? err.message : String(err),
      });
      return ResponseBuilder.error({
        code: DataSourceErrorCode.SOURCE_UNREACHABLE,
        type: 'SERVICE_UNAVAILABLE',
        message:
          'Could not discover source schema. Check connection and permissions.',
        timestamp: new Date(),
      } as any);
    }

    const lastDiscoveredAt = new Date();
    const schemaHash = createHash("sha256").update(JSON.stringify(tables)).digest("hex");
    const existing = await this.selectionRepo.findForSource(input.organizationId, source.id);
    const previousHash = existing?.schema_hash ?? null;
    const hasSelection = Array.isArray(existing?.selected_tables) && (existing!.selected_tables as any[]).length > 0;
    const driftDetected = !!(previousHash && previousHash !== schemaHash && hasSelection);
    await this.selectionRepo.upsertForSource(input.organizationId, source.id, {
      discovered_schema: tables as unknown[],
      last_discovered_at: lastDiscoveredAt,
      schema_hash: schemaHash,
    });
    if (driftDetected) {
      await this.dataSourceRepo.markStatus(source.id, input.organizationId, {
        status: DataSourceStatus.DEGRADED,
        safe_error_code: DataSourceErrorCode.SCHEMA_DRIFT_DETECTED,
      } as any);
    }

    await this.audit.record({
      organization_id: input.organizationId,
      actor_user_id: input.actorUserId,
      action: 'data_source.schema_discovered',
      resource_type: 'data_source',
      resource_id: source.id,
      metadata: { engine: source.engine, tableCount: tables.length, schemaHash, driftDetected },
      request_id: input.requestId,
    });

    return ResponseBuilder.success(
      { tables, lastDiscoveredAt },
      'Schema discovered',
    );
  }

  private async discoverPostgres(
    connectionString: string,
    tlsMode: string,
  ): Promise<DiscoveredTable[]> {
    const ssl = tlsMode === 'disable' ? false : { rejectUnauthorized: true };
    const client = new Client({
      connectionString,
      ssl,
      connectionTimeoutMillis: 8000,
      statement_timeout: 10000,
    });
    try {
      await client.connect();
      const res = await client.query<{
        table_schema: string;
        table_name: string;
        column_name: string;
        data_type: string;
        is_nullable: string;
      }>(`
        SELECT c.table_schema, c.table_name, c.column_name, c.data_type, c.is_nullable
        FROM information_schema.columns c
        JOIN information_schema.tables t
          ON t.table_schema = c.table_schema AND t.table_name = c.table_name
        WHERE c.table_schema NOT IN ('pg_catalog', 'information_schema')
          AND t.table_type = 'BASE TABLE'
        ORDER BY c.table_schema, c.table_name, c.ordinal_position
        LIMIT 5000
      `);

      const map = new Map<string, DiscoveredTable>();
      for (const row of res.rows) {
        const key = `${row.table_schema}.${row.table_name}`;
        let table = map.get(key);
        if (!table) {
          table = {
            schema: row.table_schema,
            name: row.table_name,
            columns: [],
          };
          map.set(key, table);
        }
        table.columns.push({
          name: row.column_name,
          dataType: row.data_type,
          isNullable: row.is_nullable === 'YES',
        });
      }
      return Array.from(map.values());
    } finally {
      await client.end().catch(() => undefined);
    }
  }

  private async discoverMysql(connectionString: string, tlsMode: string): Promise<DiscoveredTable[]> {
    let mysql: any;
    try {
      // @ts-ignore - optional dependency
      mysql = await import("mysql2/promise");
    } catch {
      throw new Error("mysql2 driver not installed");
    }
    const ssl = tlsMode === "disable" ? undefined : { rejectUnauthorized: true, minVersion: "TLSv1.2" };
    const conn = await mysql.createConnection({ uri: connectionString, ssl, connectTimeout: 8000 } as any);
    try {
      const [rows] = await conn.query(`
        SELECT TABLE_SCHEMA as table_schema, TABLE_NAME as table_name, COLUMN_NAME as column_name,
               DATA_TYPE as data_type, IS_NULLABLE as is_nullable
        FROM information_schema.columns
        WHERE TABLE_SCHEMA NOT IN ('mysql','information_schema','performance_schema','sys')
        ORDER BY TABLE_SCHEMA, TABLE_NAME, ORDINAL_POSITION
        LIMIT 5000
      `);
      const map = new Map<string, DiscoveredTable>();
      for (const row of rows as any[]) {
        const key = `${row.table_schema}.${row.table_name}`;
        let table = map.get(key);
        if (!table) { table = { schema: row.table_schema, name: row.table_name, columns: [] }; map.set(key, table); }
        table.columns.push({ name: row.column_name, dataType: row.data_type, isNullable: row.is_nullable === "YES" });
      }
      return Array.from(map.values());
    } finally {
      await conn.end().catch(() => undefined);
    }
  }

  private async discoverMssql(connectionString: string, _tlsMode: string): Promise<DiscoveredTable[]> {
    let mssql: any;
    try {
      // @ts-ignore - optional dependency
      mssql = await import("mssql");
    } catch {
      throw new Error("mssql driver not installed");
    }
    const pool = await mssql.connect(connectionString);
    try {
      const res = await pool.request().query(`
        SELECT TOP 5000 TABLE_SCHEMA as table_schema, TABLE_NAME as table_name, COLUMN_NAME as column_name,
               DATA_TYPE as data_type, IS_NULLABLE as is_nullable
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA NOT IN ('sys','INFORMATION_SCHEMA')
        ORDER BY TABLE_SCHEMA, TABLE_NAME, ORDINAL_POSITION
      `);
      const map = new Map<string, DiscoveredTable>();
      for (const row of res.recordset as any[]) {
        const key = `${row.table_schema}.${row.table_name}`;
        let table = map.get(key);
        if (!table) { table = { schema: row.table_schema, name: row.table_name, columns: [] }; map.set(key, table); }
        table.columns.push({ name: row.column_name, dataType: row.data_type, isNullable: row.is_nullable === "YES" });
      }
      return Array.from(map.values());
    } finally {
      await pool.close().catch(() => undefined);
    }
  }
}
