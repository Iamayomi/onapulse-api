import { Injectable } from '@nestjs/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { ResponseBuilder, createNotFoundError } from '@/common/responses';
import { AuditAction, AuditResourceType } from '@/common';
import { RecordAuditEventUseCase } from '@/domain/audit/use-cases/record-audit-event.usecase';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { IngestedEventRepository } from '@/infrastructure/database/ingested-event/ingested-event.repository';
import { CurrentStateRecordRepository } from '@/infrastructure/database/current-state/current-state-record.repository';
import { ClickHouseService } from '@/infrastructure/clickhouse/clickhouse.service';

@Injectable()
export class BackfillClickHouseUseCase {
  private readonly logger = new StructuredLogger(
    BackfillClickHouseUseCase.name,
  );
  constructor(
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly eventRepo: IngestedEventRepository,
    private readonly stateRepo: CurrentStateRecordRepository,
    private readonly clickhouse: ClickHouseService,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: {
    organizationId: string;
    dataSourceId: string;
    actorUserId?: string | null;
    requestId?: string;
    limit?: number;
    resetCursor?: boolean;
  }): Promise<
    IApiResponse<{
      eventsSent: number;
      statesSent: number;
      batches: number;
      nextEventCursor: string | null;
      nextStateCursor: string | null;
    }>
  > {
    this.logger.entry('Executing BackfillClickHouseUseCase', { organizationId: input?.organizationId, dataSourceId: input?.dataSourceId, actorUserId: input?.actorUserId, requestId: input?.requestId, limit: input?.limit, resetCursor: input?.resetCursor });
    try {
      const source = await this.dataSourceRepo.findByIdForOrg(
        input.dataSourceId,
        input.organizationId,
      );
      if (!source)
        return ResponseBuilder.error(createNotFoundError('Data source', 'id'));
      if (!this.clickhouse.isEnabled()) {
        return ResponseBuilder.success(
          {
            enabled: false,
            eventsSent: 0,
            statesSent: 0,
            batches: 0,
            nextEventCursor: (source as any).clickhouse_events_cursor ?? null,
            nextStateCursor: (source as any).clickhouse_state_cursor ?? null,
          },
          'ClickHouse is not configured; nothing to backfill',
        );
      }

      const batchSize = Math.min(Math.max(input.limit ?? 1000, 1), 5000);
      let eventsSent = 0;
      let statesSent = 0;
      let batches = 0;

      // Chunked replay from Postgres source-of-truth tables. ReplacingMergeTree makes re-inserts idempotent.
      let afterEventId: string | undefined = input.resetCursor
        ? undefined
        : ((source as any).clickhouse_events_cursor ?? undefined);
      for (;;) {
        const events = await this.eventRepo.listForSource(
          input.organizationId,
          input.dataSourceId,
          afterEventId,
          batchSize,
        );
        if (!events.length) break;
        batches++;
        const chEvents = events.map((e: any) => ({
          organization_id: e.organization_id,
          data_source_id: e.data_source_id,
          event_id: e.event_id,
          contract_version: e.contract_version ?? 1,
          source_position: e.source_position ?? '',
          table_name: e.table_name ?? '',
          op: e.op ?? '',
          schema_version: e.schema_version ?? 'v1',
          source_event_time: e.source_event_time
            ? new Date(e.source_event_time).toISOString()
            : null,
          accepted_at: (e.accepted_at
            ? new Date(e.accepted_at)
            : new Date()
          ).toISOString(),
          payload_json: JSON.stringify(e.payload ?? {}),
          mapped_payload_json: JSON.stringify(e.mapped_payload ?? {}),
        }));
        const ok = await this.clickhouse.insertEvents(chEvents);
        if (ok) eventsSent += chEvents.length;
        afterEventId = (events[events.length - 1] as any).id;
        await this.dataSourceRepo.markStatus(source.id, input.organizationId, {
          clickhouse_events_cursor: afterEventId,
        } as any);
        if (events.length < batchSize) break;
      }

      let afterStateId: string | undefined = input.resetCursor
        ? undefined
        : ((source as any).clickhouse_state_cursor ?? undefined);
      for (;;) {
        const states = await this.stateRepo.listForSource(
          input.organizationId,
          input.dataSourceId,
          afterStateId,
          batchSize,
        );
        if (!states.length) break;
        batches++;
        const chStates = states.map((r: any) => ({
          organization_id: r.organization_id,
          data_source_id: r.data_source_id,
          table_name: r.table_name,
          record_key: r.record_key,
          schema_version: r.schema_version ?? 'v1',
          is_deleted: r.is_deleted ? 1 : 0,
          source_event_time: r.source_event_time
            ? new Date(r.source_event_time).toISOString()
            : null,
          updated_at: (r.updated_at
            ? new Date(r.updated_at)
            : new Date()
          ).toISOString(),
          payload_json: JSON.stringify(r.payload ?? {}),
        }));
        const ok = await this.clickhouse.insertCurrentState(chStates);
        if (ok) statesSent += chStates.length;
        afterStateId = (states[states.length - 1] as any).id;
        await this.dataSourceRepo.markStatus(source.id, input.organizationId, {
          clickhouse_state_cursor: afterStateId,
        } as any);
        if (states.length < batchSize) break;
      }

      await this.recordAuditEvent.execute({
        organization_id: input.organizationId,
        actor_user_id: input.actorUserId ?? null,
        action: AuditAction.DATA_SOURCE_CLICKHOUSE_BACKFILL,
        resource_type: AuditResourceType.DATA_SOURCE,
        resource_id: source.id,
        metadata: {
          eventsSent,
          statesSent,
          batches,
          batchSize,
          resetCursor: !!input.resetCursor,
        },
        request_id: input.requestId,
      });

      return ResponseBuilder.success(
        {
          enabled: true,
          eventsSent,
          statesSent,
          batches,
          nextEventCursor: afterEventId ?? null,
          nextStateCursor: afterStateId ?? null,
        },
        'ClickHouse backfill completed',
      );
    } catch (error) {
      this.logger.error('ClickHouse backfill failed', error);
      return ResponseBuilder.internalError('Failed to backfill ClickHouse');
    }
  }
}
