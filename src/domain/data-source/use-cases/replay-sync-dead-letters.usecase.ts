import { Injectable } from '@nestjs/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { ResponseBuilder, createNotFoundError } from '@/common/responses';
import { AuditAction, AuditResourceType } from '@/common';
import { RecordAuditEventUseCase } from '@/domain/audit/use-cases/record-audit-event.usecase';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { SyncDeadLetterRepository } from '@/infrastructure/database/sync-dead-letter/sync-dead-letter.repository';
import { IngestConnectorBatchUseCase } from './ingest-connector-batch.usecase';

@Injectable()
export class ReplaySyncDeadLettersUseCase {
  private readonly logger = new StructuredLogger(
    ReplaySyncDeadLettersUseCase.name,
  );
  constructor(
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly deadLetterRepo: SyncDeadLetterRepository,
    private readonly ingest: IngestConnectorBatchUseCase,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: {
    organizationId: string;
    dataSourceId: string;
    actorUserId?: string | null;
    requestId?: string;
    limit?: number;
  }): Promise<
    IApiResponse<{ attempted: number; replayed: number; resolved: number }>
  > {
    this.logger.entry('Executing ReplaySyncDeadLettersUseCase', { organizationId: input?.organizationId, dataSourceId: input?.dataSourceId, actorUserId: input?.actorUserId, requestId: input?.requestId, limit: input?.limit });
    try {
      const source = await this.dataSourceRepo.findByIdForOrg(
        input.dataSourceId,
        input.organizationId,
      );
      if (!source)
        return ResponseBuilder.error(createNotFoundError('Data source', 'id'));

      const rows = await this.deadLetterRepo.findUnresolvedForSource(
        input.organizationId,
        input.dataSourceId,
        input.limit ?? 100,
      );
      let replayed = 0;
      let resolved = 0;

      for (const row of rows) {
        const ev = (row.raw_event ?? {}) as any;
        if (!ev?.eventId) continue;
        const result = await this.ingest.ingestForSource({
          organizationId: input.organizationId,
          dataSourceId: input.dataSourceId,
          connectorId: row.connector_id,
          streamKey: row.stream_key || 'default',
          kind: 'cdc',
          checkpoint: {
            replayedFromDeadLetterId: row.id,
            at: new Date().toISOString(),
          },
          events: [
            {
              eventId: String(ev.eventId),
              table: ev.table,
              op: ev.op,
              payload: ev.payload ?? {},
              eventTime: ev.eventTime,
            },
          ],
        });
        await this.deadLetterRepo.markReplayed(row.id);
        if (result.success) {
          const data: any = result.data;
          if ((data?.accepted ?? 0) > 0 || (data?.duplicates ?? 0) > 0) {
            await this.deadLetterRepo.resolve(
              row.id,
              input.organizationId,
              input.dataSourceId,
              'replayed',
            );
            replayed++;
            resolved++;
          }
        }
      }

      await this.recordAuditEvent.execute({
        organization_id: input.organizationId,
        actor_user_id: input.actorUserId ?? null,
        action: AuditAction.DATA_SOURCE_DEAD_LETTERS_REPLAYED,
        resource_type: AuditResourceType.DATA_SOURCE,
        resource_id: source.id,
        metadata: { attempted: rows.length, replayed, resolved, triggeredBy: input.actorUserId ? 'user' : 'system' },
        request_id: input.requestId,
      });

      return ResponseBuilder.success(
        { attempted: rows.length, replayed, resolved },
        'Dead letters replayed',
      );
    } catch (error) {
      this.logger.error('Replay dead letters failed', error);
      return ResponseBuilder.internalError('Failed to replay dead letters');
    }
  }
}
