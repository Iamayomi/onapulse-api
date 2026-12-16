import { Injectable } from '@nestjs/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { SensitiveFieldAction } from '@/common';
import { createNotFoundError, createUnauthenticatedError, ResponseBuilder } from '@/common/responses';
import {
  hashConnectorCredential,
  safeEqualHex,
} from '@/common/utils/connector-auth.util';
import { RecordAuditEventUseCase } from '@/domain/audit/use-cases/record-audit-event.usecase';
import { ConnectorInstanceRepository } from '@/infrastructure/database/connector-instance/connector-instance.repository';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { DataSourceSelectionRepository } from '@/infrastructure/database/data-source-selection/data-source-selection.repository';
import { SyncCheckpointRepository } from '@/infrastructure/database/sync-checkpoint/sync-checkpoint.repository';
import { SyncRunRepository } from '@/infrastructure/database/sync-run/sync-run.repository';
import { IngestedEventRepository } from '@/infrastructure/database/ingested-event/ingested-event.repository';
import { CurrentStateRecordRepository } from '@/infrastructure/database/current-state/current-state-record.repository';
import { ClickHouseService } from '@/infrastructure/clickhouse/clickhouse.service';
import { SyncDeadLetterRepository } from '@/infrastructure/database/sync-dead-letter/sync-dead-letter.repository';

type InEvent = {
  eventId: string;
  table?: string;
  op?: string;
  payload?: Record<string, unknown>;
  eventTime?: string;
  sourcePosition?: string;
  contractVersion?: number;
  schemaVersion?: string;
};

@Injectable()
export class IngestConnectorBatchUseCase {
  private readonly logger = new StructuredLogger(
    IngestConnectorBatchUseCase.name,
  );
  constructor(
    private readonly connectorRepo: ConnectorInstanceRepository,
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly selectionRepo: DataSourceSelectionRepository,
    private readonly checkpointRepo: SyncCheckpointRepository,
    private readonly runRepo: SyncRunRepository,
    private readonly eventRepo: IngestedEventRepository,
    private readonly currentStateRepo: CurrentStateRecordRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
    private readonly clickhouse: ClickHouseService,
    private readonly deadLetterRepo: SyncDeadLetterRepository,
  ) {}

  async execute(input: {
    connectorId: string;
    connectorCredential: string;
    streamKey?: string;
    kind?: 'snapshot' | 'cdc' | 'discovery';
    checkpoint?: Record<string, unknown>;
    events?: InEvent[];
  }): Promise<
    IApiResponse<{
      duplicates: number;
      rejected: number;
      checkpointStatus: string;
    }>
  > {
    this.logger.entry('Executing IngestConnectorBatchUseCase', { connectorId: input?.connectorId, streamKey: input?.streamKey, kind: input?.kind });
    try {
      const connector = await this.connectorRepo.findById(input.connectorId);
      if (!connector || !connector.credential_ref || connector.revoked_at) {
        return ResponseBuilder.error(createUnauthenticatedError('Connector not authorized'));
      }
      const ref = hashConnectorCredential(input.connectorCredential || '');
      if (!safeEqualHex(ref, connector.credential_ref)) {
        return ResponseBuilder.error(createUnauthenticatedError('Connector not authorized'));
      }
      return this.ingestForSource({
        organizationId: connector.organization_id,
        dataSourceId: connector.data_source_id,
        connectorId: connector.id,
        streamKey: input.streamKey,
        kind: input.kind,
        checkpoint: input.checkpoint,
        events: input.events,
      });
    } catch (error) {
      this.logger.error('Ingest connector batch failed', error);
      return ResponseBuilder.internalError('Failed to ingest batch');
    }
  }

  async ingestForSource(input: {
    organizationId: string;
    dataSourceId: string;
    connectorId?: string | null;
    streamKey?: string;
    kind?: 'snapshot' | 'cdc' | 'discovery';
    checkpoint?: Record<string, unknown>;
    events?: InEvent[];
  }): Promise<
    IApiResponse<{
      accepted: number;
      duplicates: number;
      rejected: number;
      checkpointStatus: string;
    }>
  > {
    try {
      const source = await this.dataSourceRepo.findByIdForOrg(
        input.dataSourceId,
        input.organizationId,
      );
      if (!source)
        return ResponseBuilder.error(createNotFoundError('Data source', 'id'));
      if (source.status === 'paused' || source.status === 'deleting') {
        return ResponseBuilder.error(createUnauthenticatedError('Data source is not accepting events'));
      }

      const selection = await this.selectionRepo.findForSource(
        input.organizationId,
        source.id,
      );
      const selectedTableDefs = ((selection?.selected_tables as any[]) ?? [])
        .map((t: any) => ({
          name: String(t?.name ?? t?.table ?? ''),
          columns: Array.isArray(t?.columns)
            ? t.columns
                .map((c: any) => String(c?.name ?? c).trim())
                .filter(Boolean)
            : [],
        }))
        .filter((t: any) => t.name);
      const selectedTables = new Set(selectedTableDefs.map((t: any) => t.name));
      const selectedColumnsByTable = new Map<string, Set<string>>(
        selectedTableDefs
          .filter((t: any) => t.columns.length > 0)
          .map((t: any) => [t.name, new Set(t.columns)]),
      );
      // Default deny: no customer data replication until a selection is confirmed.
      const enforceSelection = true;
      const sensitiveRules: Array<{
        table: string;
        field: string;
        action: SensitiveFieldAction;
      }> = ((selection?.sensitive_fields as any[]) ?? []).map((r: any) => ({
        table: String(r.table ?? r.tableName ?? ''),
        field: String(r.field ?? r.column ?? ''),
        action: r.action === SensitiveFieldAction.MASK ? SensitiveFieldAction.MASK : SensitiveFieldAction.EXCLUDE,
      }));
      const schemaVersion = `v${Number(selection?.config_version ?? 1)}`;

      const run = await this.runRepo.createRun({
        organization_id: input.organizationId,
        data_source_id: source.id,
        connector_id: input.connectorId ?? null,
        kind: input.kind ?? 'cdc',
        status: 'running',
        started_at: new Date(),
        records_in: (input.events ?? []).length,
      } as any);

      let accepted = 0;
      let duplicates = 0;
      let rejected = 0;
      const chEvents: Array<Record<string, unknown>> = [];
      const chStates: Array<Record<string, unknown>> = [];

      for (const ev of input.events ?? []) {
        try {
          if (!ev?.eventId || typeof ev.eventId !== 'string') {
            rejected++;
            await this.deadLetterRepo.record({
              organization_id: input.organizationId,
              data_source_id: source.id,
              connector_id: input.connectorId ?? null,
              stream_key: input.streamKey ?? 'default',
              event_id: (ev as any)?.eventId ?? null,
              reason: 'invalid_event_id',
              safe_error_code: 'INVALID_EVENT',
              payload: { table: (ev as any)?.table ?? null },
              raw_event: ev as any,
            } as any);
            continue;
          }
          // Enforce stored selection: default no replication until confirmed.
          if (enforceSelection) {
            if (
              selectedTables.size === 0 ||
              (ev.table && !selectedTables.has(ev.table))
            ) {
              rejected++;
              continue;
            }
          }

          const payload0 = this.applyColumnSelection(
            ev.table,
            (ev.payload ?? {}) as Record<string, unknown>,
            selectedColumnsByTable,
          );
          const payload = this.applySensitiveRules(
            ev.table,
            payload0,
            sensitiveRules,
          );
          const mapped = this.mapPayload(payload);
          const sourceEventTimeRaw = ev.eventTime
            ? new Date(ev.eventTime)
            : null;
          const sourceEventTime =
            sourceEventTimeRaw && !Number.isNaN(sourceEventTimeRaw.getTime())
              ? sourceEventTimeRaw
              : null;
          const acceptedAt = new Date();
          const sourcePosition = ev.sourcePosition
            ? String(ev.sourcePosition).slice(0, 255)
            : null;
          const eventSchemaVersion = ev.schemaVersion
            ? String(ev.schemaVersion).slice(0, 64)
            : schemaVersion;

          const inserted = await this.eventRepo.insertIfNew({
            organization_id: input.organizationId,
            data_source_id: source.id,
            event_id: ev.eventId,
            contract_version: Number(ev.contractVersion ?? 1) || 1,
            source_position: sourcePosition,
            table_name: ev.table ?? null,
            op: ev.op ?? null,
            payload,
            mapped_payload: mapped,
            schema_version: eventSchemaVersion,
            source_event_time: sourceEventTime,
            accepted_at: acceptedAt,
          } as any);

          if (inserted) {
            accepted++;
            const recordKey = this.recordKey(ev, payload);
            const isDelete = String(ev.op ?? '').toLowerCase() === 'delete';
            await this.currentStateRepo.upsertState({
              organization_id: input.organizationId,
              data_source_id: source.id,
              table_name: ev.table ?? 'unknown',
              record_key: recordKey,
              schema_version: eventSchemaVersion,
              payload: isDelete ? {} : mapped,
              source_event_time: sourceEventTime,
              last_event_id: ev.eventId,
              is_deleted: isDelete,
            } as any);

            chEvents.push({
              organization_id: input.organizationId,
              data_source_id: source.id,
              event_id: ev.eventId,
              contract_version: Number(ev.contractVersion ?? 1) || 1,
              source_position: sourcePosition ?? '',
              table_name: ev.table ?? '',
              op: ev.op ?? '',
              schema_version: eventSchemaVersion,
              source_event_time: sourceEventTime
                ? sourceEventTime.toISOString()
                : null,
              accepted_at: acceptedAt.toISOString(),
              payload_json: JSON.stringify(payload),
              mapped_payload_json: JSON.stringify(mapped),
            });
            chStates.push({
              organization_id: input.organizationId,
              data_source_id: source.id,
              table_name: ev.table ?? 'unknown',
              record_key: recordKey,
              schema_version: schemaVersion,
              is_deleted: isDelete ? 1 : 0,
              source_event_time: sourceEventTime
                ? sourceEventTime.toISOString()
                : null,
              updated_at: acceptedAt.toISOString(),
              payload_json: JSON.stringify(isDelete ? {} : mapped),
            });
          } else {
            duplicates++;
          }
        } catch (e) {
          rejected++;
          await this.deadLetterRepo
            .record({
              organization_id: input.organizationId,
              data_source_id: source.id,
              connector_id: input.connectorId ?? null,
              stream_key: input.streamKey ?? 'default',
              event_id: (ev as any)?.eventId ?? null,
              reason: 'processing_error',
              safe_error_code: 'INGEST_EVENT_FAILED',
              payload: {
                table: (ev as any)?.table ?? null,
                message:
                  e instanceof Error
                    ? e.message.slice(0, 200)
                    : String(e).slice(0, 200),
              },
              raw_event: ev as any,
            } as any)
            .catch(() => undefined);
        }
      }

      // Best-effort ClickHouse sink (non-fatal; Postgres remains source of truth).
      await this.clickhouse.insertEvents(chEvents).catch(() => undefined);
      await this.clickhouse.insertCurrentState(chStates).catch(() => undefined);

      const checkpointStatus = 'healthy';
      await this.checkpointRepo.upsertCheckpoint({
        orgId: input.organizationId,
        dataSourceId: source.id,
        connectorId: input.connectorId ?? null,
        streamKey: input.streamKey ?? 'default',
        checkpoint: {
          ...(input.checkpoint ?? {}),
          schemaVersion,
          schemaHash: selection?.schema_hash ?? null,
          lastBatchAt: new Date().toISOString(),
        },
        status: checkpointStatus,
        lastEventAt: new Date(),
        safeErrorCode: null,
        schemaHash: selection?.schema_hash ?? null,
      });

      await this.runRepo.finish(run.id, {
        status: 'completed',
        records_in: (input.events ?? []).length,
        records_accepted: accepted,
        records_rejected: rejected,
        details: { duplicates },
      } as any);
      await this.dataSourceRepo.markStatus(source.id, input.organizationId, {
        status:
          source.status === 'failed' ? ('degraded' as any) : source.status,
        last_sync_at: new Date(),
        last_connected_at: new Date(),
        safe_error_code: null,
      } as any);

      return ResponseBuilder.success(
        { accepted, duplicates, rejected, checkpointStatus },
        'Batch ingested',
      );
    } catch (error) {
      this.logger.error('Ingest connector batch failed', error);
      return ResponseBuilder.internalError('Failed to ingest batch');
    }
  }

  private applyColumnSelection(
    table: string | undefined,
    payload: Record<string, unknown>,
    selectedColumnsByTable: Map<string, Set<string>>,
  ): Record<string, unknown> {
    if (!table || !payload || typeof payload !== 'object') return payload ?? {};
    const cols = selectedColumnsByTable.get(table);
    if (!cols || cols.size === 0) return { ...payload }; // no column restriction specified
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(payload)) {
      if (cols.has(k)) out[k] = v;
    }
    // Preserve common key fields when present for stable current-state upserts.
    for (const k of ['id', '_id', 'ID', 'uuid']) {
      if (k in payload && !(k in out)) out[k] = (payload as any)[k];
    }
    return out;
  }

  private applySensitiveRules(
    table: string | undefined,
    payload: Record<string, unknown>,
    rules: Array<{ table: string; field: string; action: SensitiveFieldAction }>,
  ): Record<string, unknown> {
    if (!table || !payload || typeof payload !== 'object') return payload ?? {};
    const out: Record<string, unknown> = { ...payload };
    for (const r of rules) {
      if (r.table !== table) continue;
      if (!(r.field in out)) continue;
      if (r.action === 'exclude') delete out[r.field];
      else out[r.field] = '[MASKED]';
    }
    return out;
  }

  // Minimal normalized type mapping (schema-versioned). Full ClickHouse model mapping is a follow-up.
  private mapPayload(
    payload: Record<string, unknown>,
  ): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(payload ?? {})) {
      out[k] = this.mapValue(v);
    }
    return out;
  }

  private recordKey(ev: InEvent, payload: Record<string, unknown>): string {
    const p = payload ?? {};
    const candidate =
      p['id'] ??
      p['_id'] ??
      p['ID'] ??
      p['uuid'] ??
      (p['documentKey'] as any)?.['_id'];
    if (
      candidate !== undefined &&
      candidate !== null &&
      String(candidate) !== ''
    ) {
      return String(
        typeof candidate === 'object' ? JSON.stringify(candidate) : candidate,
      ).slice(0, 512);
    }
    // Fallback: stable hash of payload for snapshot rows without an id.
    const base = JSON.stringify(p);
    let h = 0;
    for (let i = 0; i < base.length; i++)
      h = ((h << 5) - h + base.charCodeAt(i)) | 0;
    return `${ev.table ?? 'row'}:${(h >>> 0).toString(16)}`;
  }

  private mapValue(v: unknown): unknown {
    if (v === null || v === undefined) return null;
    if (v instanceof Date) return v.toISOString();
    if (typeof v === 'bigint') return v.toString();
    if (Buffer.isBuffer(v))
      return { __type: 'bytes', base64: v.toString('base64') };
    if (Array.isArray(v)) return v.map((x) => this.mapValue(x));
    if (typeof v === 'object') {
      const obj = v as Record<string, unknown>;
      // Common Mongo/BSON-ish shapes when serialized
      if (
        obj._bsontype === 'ObjectId' &&
        typeof (obj as any).toString === 'function'
      )
        return String(obj);
      if (obj.$date) return new Date(String(obj.$date)).toISOString();
      if (obj.$numberDecimal) return String(obj.$numberDecimal);
      const nested: Record<string, unknown> = {};
      for (const [k, vv] of Object.entries(obj)) nested[k] = this.mapValue(vv);
      return nested;
    }
    if (typeof v === 'number' && !Number.isFinite(v)) return null;
    return v;
  }
}
