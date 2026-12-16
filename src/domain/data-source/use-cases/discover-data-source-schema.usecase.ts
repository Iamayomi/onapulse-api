import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { Client } from 'pg';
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
import {
  ResponseBuilder,
  createInvalidError,
  createNotFoundError,
  createServiceUnavailableError,
} from '@/common/responses';
import { decryptSecret } from '@/common/utils/secret-crypto.util';
import { RecordAuditEventUseCase } from '@/domain/audit/use-cases/record-audit-event.usecase';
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
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: {
    organizationId: string;
    dataSourceId: string;
    actorUserId: string;
    requestId?: string;
  }): Promise<
    IApiResponse<{ tables: DiscoveredTable[]; lastDiscoveredAt: Date }>
  > {
    this.logger.entry('Executing DiscoverDataSourceSchemaUseCase', { organizationId: input?.organizationId, dataSourceId: input?.dataSourceId, actorUserId: input?.actorUserId, requestId: input?.requestId });
    const source = await this.dataSourceRepo.findByIdForOrg(
      input.dataSourceId,
      input.organizationId,
    );
    if (!source)
      return ResponseBuilder.error(createNotFoundError('Data source', 'id'));

    if (source.engine === DataSourceEngine.MONGODB) {
      return ResponseBuilder.error(
        createInvalidError(
          'engine',
          'MongoDB schema discovery is handled by the connector agent.',
        ),
      );
    }

    if (!source.credential_secret_ref) {
      return ResponseBuilder.error(
        createInvalidError(
          'credential',
          'No credential configured for this data source.',
        ),
      );
    }

    const credential = await this.credentialRepo.findActiveById(
      source.credential_secret_ref,
      input.organizationId,
    );
    if (!credential || credential.revoked_at) {
      return ResponseBuilder.error(
        createInvalidError(
          'credential',
          'Source credential is missing or revoked.',
        ),
      );
    }

    let connectionString: string;
    try {
      connectionString = decryptSecret(credential.encrypted_value);
    } catch (err) {
      this.logger.error('Failed to decrypt source credential', err);
      return ResponseBuilder.error(
        createInvalidError('credential', 'Source credential is unavailable.'),
      );
    }

    const tlsMode = (source.tls_mode || 'require') as string;
    let tables: DiscoveredTable[] = [];
    try {
      if (source.engine === DataSourceEngine.POSTGRESQL) {
        tables = await this.discoverPostgres(connectionString, tlsMode);
      } else if (source.engine === DataSourceEngine.MYSQL) {
        tables = await this.discoverMysql(connectionString, tlsMode);
      } else if (source.engine === DataSourceEngine.MSSQL) {
        tables = await this.discoverMssql(connectionString, tlsMode);
      } else {
        return ResponseBuilder.error(
          createInvalidError(
            'engine',
            'Unsupported data source engine for discovery',
          ),
        );
      }
    } catch (err) {
      this.logger.error('Schema discovery failed', err, {
        dataSourceId: source.id,
        engine: source.engine,
      });
      return ResponseBuilder.error(
        createServiceUnavailableError(
          'Could not discover source schema. Verify connectivity and permissions.',
        ),
      );
    }

    const lastDiscoveredAt = new Date();
    const schemaHash = createHash('sha256')
      .update(JSON.stringify(tables))
      .digest('hex');
    const existing = await this.selectionRepo.findForSource(
      input.organizationId,
      source.id,
    );
    const previousHash = existing?.schema_hash ?? null;
    const hasSelection =
      Array.isArray(existing?.selected_tables) &&
      (existing!.selected_tables as any[]).length > 0;
    const driftDetected = !!(
      previousHash &&
      previousHash !== schemaHash &&
      hasSelection
    );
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

    await this.recordAuditEvent.execute({
      organization_id: input.organizationId,
      actor_user_id: input.actorUserId,
      action: AuditAction.DATA_SOURCE_SCHEMA_DISCOVERED,
      resource_type: AuditResourceType.DATA_SOURCE,
      resource_id: source.id,
      metadata: {
        engine: source.engine,
        tableCount: tables.length,
        schemaHash,
        driftDetected,
      },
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
    await client.connect();
    try {
      const res = await client.query<{
        table_schema: string;
        table_name: string;
        column_name: string;
        data_type: string;
        is_nullable: 'YES' | 'NO';
      }>(`
        SELECT table_schema, table_name, column_name, data_type, is_nullable
        FROM information_schema.columns
        WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
        ORDER BY table_schema, table_name, ordinal_position
        LIMIT 5000
      `);
      return this.shapeRows(res.rows);
    } finally {
      await client.end().catch(() => undefined);
    }
  }

  private async discoverMysql(
    connectionString: string,
    tlsMode: string,
  ): Promise<DiscoveredTable[]> {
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
      const [rows] = await conn.query(
        `
        SELECT TABLE_SCHEMA as table_schema, TABLE_NAME as table_name, COLUMN_NAME as column_name,
               DATA_TYPE as data_type, IS_NULLABLE as is_nullable
        FROM information_schema.columns
        WHERE TABLE_SCHEMA NOT IN ('mysql','information_schema','performance_schema','sys')
        ORDER BY TABLE_SCHEMA, TABLE_NAME, ORDINAL_POSITION
        LIMIT 5000
      `,
      );
      return this.shapeRows(rows as any[]);
    } finally {
      await conn.end().catch(() => undefined);
    }
  }

  private async discoverMssql(
    connectionString: string,
    _tlsMode: string,
  ): Promise<DiscoveredTable[]> {
    const pool = await mssql.connect(connectionString as any);
    try {
      const res = await pool.request().query(`
        SELECT TOP 5000 TABLE_SCHEMA as table_schema, TABLE_NAME as table_name, COLUMN_NAME as column_name,
               DATA_TYPE as data_type, IS_NULLABLE as is_nullable
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA NOT IN ('sys','INFORMATION_SCHEMA')
        ORDER BY TABLE_SCHEMA, TABLE_NAME, ORDINAL_POSITION
      `);
      return this.shapeRows((res.recordset as any[]) ?? []);
    } finally {
      await pool.close().catch(() => undefined);
    }
  }

  private shapeRows(rows: any[]): DiscoveredTable[] {
    const byTable = new Map<string, DiscoveredTable>();
    for (const r of rows) {
      const schema = String(r.table_schema);
      const name = String(r.table_name);
      const key = `${schema}.${name}`;
      if (!byTable.has(key))
        byTable.set(key, { schema, name, columns: [] as DiscoveredColumn[] });
      byTable.get(key)!.columns.push({
        name: String(r.column_name),
        dataType: String(r.data_type),
        isNullable: String(r.is_nullable).toUpperCase() === 'YES',
      });
    }
    return Array.from(byTable.values());
  }
}
