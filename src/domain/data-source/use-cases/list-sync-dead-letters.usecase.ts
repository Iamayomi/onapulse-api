import { Injectable } from '@nestjs/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { ResponseBuilder, createNotFoundError } from '@/common/responses';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { SyncDeadLetterRepository } from '@/infrastructure/database/sync-dead-letter/sync-dead-letter.repository';

@Injectable()
export class ListSyncDeadLettersUseCase {
  private readonly logger = new StructuredLogger(
    ListSyncDeadLettersUseCase.name,
  );
  constructor(
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly deadLetterRepo: SyncDeadLetterRepository,
  ) {}

  async execute(
    organizationId: string,
    dataSourceId: string,
  ): Promise<IApiResponse<any[]>> {
    this.logger.entry('Executing ListSyncDeadLettersUseCase', { organizationId, dataSourceId });
    try {
      const source = await this.dataSourceRepo.findByIdForOrg(
        dataSourceId,
        organizationId,
      );
      if (!source)
        return ResponseBuilder.error(createNotFoundError('Data source', 'id'));
      const rows = await this.deadLetterRepo.listForSource(
        organizationId,
        dataSourceId,
        100,
      );
      return ResponseBuilder.success(
        rows.map((r) => ({
          id: r.id,
          streamKey: r.stream_key,
          eventId: r.event_id,
          reason: r.reason,
          safeErrorCode: r.safe_error_code,
          payload: r.payload,
          replayCount: (r as any).replay_count ?? 0,
          lastReplayAt: (r as any).last_replay_at ?? null,
          resolvedAt: (r as any).resolved_at ?? null,
          resolutionNote: (r as any).resolution_note ?? null,
          createdAt: r.created_at,
        })),
        'Dead letters retrieved',
      );
    } catch (error) {
      this.logger.error('List dead letters failed', error);
      return ResponseBuilder.internalError('Failed to list dead letters');
    }
  }
}
