import { Injectable } from '@nestjs/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { ResponseBuilder, createNotFoundError } from '@/common/responses';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { ConnectorInstanceRepository } from '@/infrastructure/database/connector-instance/connector-instance.repository';
import { SyncCheckpointRepository } from '@/infrastructure/database/sync-checkpoint/sync-checkpoint.repository';
import { SyncRunRepository } from '@/infrastructure/database/sync-run/sync-run.repository';
import { SyncDeadLetterRepository } from '@/infrastructure/database/sync-dead-letter/sync-dead-letter.repository';
import { DataSourceSelectionRepository } from '@/infrastructure/database/data-source-selection/data-source-selection.repository';
import { toSafeDataSourceView } from '../data-source.mapper';
import { DataSourceSafeView } from '../interface/data-source.interface';

export interface DataSourceStatusView {
  source: DataSourceSafeView;
  connectors: Array<{
    id: string;
    status: string;
    agent_version: string | null;
    last_heartbeat_at: Date | null;
    heartbeat_age_seconds: number | null;
    revoked_at: Date | null;
    created_at: Date;
  }>;
  checkpoints: Array<{
    streamKey: string;
    status: string;
    lastEventAt: Date | null;
    lastAcceptedAt: Date | null;
    safeErrorCode: string | null;
    lagSeconds: number | null;
  }>;
  latestRun: {
    id: string;
    kind: string;
    status: string;
    startedAt: Date;
    finishedAt: Date | null;
    recordsAccepted: number;
    recordsRejected: number;
    safeErrorCode: string | null;
  } | null;
  freshness: {
    lastEventAt: Date | null;
    lastAcceptedAt: Date | null;
    freshnessSeconds: number | null;
  };
  deadLetterCount: number;
  schema: {
    lastDiscoveredAt: Date | null;
    schemaHash: string | null;
    driftDetected: boolean;
  };
}

@Injectable()
export class GetDataSourceStatusUseCase {
  private readonly logger = new StructuredLogger(
    GetDataSourceStatusUseCase.name,
  );

  constructor(
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly connectorRepo: ConnectorInstanceRepository,
    private readonly checkpointRepo: SyncCheckpointRepository,
    private readonly runRepo: SyncRunRepository,
    private readonly deadLetterRepo: SyncDeadLetterRepository,
    private readonly selectionRepo: DataSourceSelectionRepository,
  ) {}

  async execute(
    organizationId: string,
    dataSourceId: string,
  ): Promise<IApiResponse<DataSourceStatusView>> {
    this.logger.entry('Executing GetDataSourceStatusUseCase', { organizationId, dataSourceId });
    try {
      const source = await this.dataSourceRepo.findByIdForOrg(
        dataSourceId,
        organizationId,
      );
      if (!source)
        return ResponseBuilder.error(createNotFoundError('Data source', 'id'));

      const [connectors, checkpoints, latestRun, deadLetters, selection] =
        await Promise.all([
          this.connectorRepo.listForSource(organizationId, source.id),
          this.checkpointRepo.findForSource(organizationId, source.id),
          this.runRepo.latestForSource(organizationId, source.id),
          this.deadLetterRepo.listForSource(organizationId, source.id, 100),
          this.selectionRepo.findForSource(organizationId, source.id),
        ]);
      const unresolvedDeadLetters = deadLetters.filter(
        (d: any) => !d.resolved_at,
      );

      const now = Date.now();
      const age = (d: Date | null | undefined) =>
        d
          ? Math.max(0, Math.floor((now - new Date(d).getTime()) / 1000))
          : null;
      const lastEventAt = checkpoints.reduce<Date | null>((acc, c) => {
        const v = c.last_event_at ?? null;
        if (!v) return acc;
        if (!acc) return v;
        return new Date(v).getTime() > new Date(acc).getTime() ? v : acc;
      }, null);
      const lastAcceptedAt = checkpoints.reduce<Date | null>((acc, c) => {
        const v = c.last_accepted_at ?? null;
        if (!v) return acc;
        if (!acc) return v;
        return new Date(v).getTime() > new Date(acc).getTime() ? v : acc;
      }, null);

      return ResponseBuilder.success(
        {
          source: toSafeDataSourceView(source),
          connectors: connectors.map((c) => ({
            id: c.id,
            status: c.status,
            agent_version: c.agent_version,
            last_heartbeat_at: c.last_heartbeat_at ?? null,
            heartbeat_age_seconds: age(c.last_heartbeat_at ?? null),
            revoked_at: c.revoked_at ?? null,
            created_at: c.created_at,
          })),
          checkpoints: checkpoints.map((c) => ({
            streamKey: c.stream_key,
            status: c.status,
            lastEventAt: c.last_event_at ?? null,
            lastAcceptedAt: c.last_accepted_at ?? null,
            safeErrorCode: c.safe_error_code ?? null,
            lagSeconds: age(c.last_event_at ?? null),
          })),
          latestRun: latestRun
            ? {
                id: latestRun.id,
                kind: latestRun.kind,
                status: latestRun.status,
                startedAt: latestRun.started_at,
                finishedAt: latestRun.finished_at ?? null,
                recordsAccepted: latestRun.records_accepted,
                recordsRejected: latestRun.records_rejected,
                safeErrorCode: latestRun.safe_error_code ?? null,
              }
            : null,
          freshness: {
            lastEventAt,
            lastAcceptedAt,
            freshnessSeconds: age(lastAcceptedAt ?? lastEventAt),
          },
          deadLetterCount: unresolvedDeadLetters.length,
          schema: {
            lastDiscoveredAt: selection?.last_discovered_at ?? null,
            schemaHash: selection?.schema_hash ?? null,
            driftDetected: !!(
              selection?.schema_hash &&
              checkpoints.some(
                (c: any) =>
                  c.schema_hash && c.schema_hash !== selection.schema_hash,
              )
            ),
          },
        },
        'Data source status retrieved',
      );
    } catch (error) {
      this.logger.error('Get data source status failed', error);
      return ResponseBuilder.internalError('Failed to get data source status');
    }
  }
}
