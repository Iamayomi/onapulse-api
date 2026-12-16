import { Module } from "@nestjs/common";
import { InfrastructureModule } from "@/infrastructure/infrastructure.module";
import { AuditModule } from "@/domain/audit/audit.module";
import { RegisterDataSourceUseCase } from "./use-cases/register-data-source.usecase";
import { ListDataSourcesUseCase } from "./use-cases/list-data-sources.usecase";
import { GetDataSourceUseCase } from "./use-cases/get-data-source.usecase";
import { GetDataSourceStatusUseCase } from "./use-cases/get-data-source-status.usecase";
import { TestDataSourceConnectionUseCase } from "./use-cases/test-data-source-connection.usecase";
import { PauseDataSourceUseCase } from "./use-cases/pause-data-source.usecase";
import { ResumeDataSourceUseCase } from "./use-cases/resume-data-source.usecase";
import { DeleteDataSourceUseCase } from "./use-cases/delete-data-source.usecase";
import { RegisterConnectorUseCase } from "./use-cases/register-connector.usecase";
import { RotateDataSourceCredentialUseCase } from "./use-cases/rotate-data-source-credential.usecase";
import { DiscoverDataSourceSchemaUseCase } from "./use-cases/discover-data-source-schema.usecase";
import { UpdateDataSourceSelectionUseCase } from "./use-cases/update-data-source-selection.usecase";
import { GetDataSourceSelectionUseCase } from "./use-cases/get-data-source-selection.usecase";
import { ConnectorHeartbeatUseCase } from "./use-cases/connector-heartbeat.usecase";
import { GetConnectorWorkUseCase } from "./use-cases/get-connector-work.usecase";
import { IngestConnectorBatchUseCase } from "./use-cases/ingest-connector-batch.usecase";
import { ReportConnectorDiscoveryUseCase } from "./use-cases/report-connector-discovery.usecase";
import { ListSyncDeadLettersUseCase } from "./use-cases/list-sync-dead-letters.usecase";
import { ResolveSyncDeadLetterUseCase } from "./use-cases/resolve-sync-dead-letter.usecase";
import { ResetDataSourceSyncUseCase } from "./use-cases/reset-data-source-sync.usecase";
import { ReplaySyncDeadLettersUseCase } from "./use-cases/replay-sync-dead-letters.usecase";
import { BackfillClickHouseUseCase } from "./use-cases/backfill-clickhouse.usecase";
import { RunClickHouseBackfillQueueUseCase } from "./use-cases/run-clickhouse-backfill-queue.usecase";
import { RunSyncDeadLetterReplayQueueUseCase } from "./use-cases/run-sync-dead-letter-replay-queue.usecase";
import { EnqueueClickHouseBackfillUseCase } from "./use-cases/enqueue-clickhouse-backfill.usecase";
import { EnqueueSyncDeadLetterReplayUseCase } from "./use-cases/enqueue-sync-dead-letter-replay.usecase";
import { ClickHouseModule } from "@/infrastructure/clickhouse/clickhouse.module";
import { BullModule } from "@nestjs/bullmq";
import { QueueName } from "@/infrastructure/queue/queue.constants";

const useCases = [
  RegisterDataSourceUseCase,
  ListDataSourcesUseCase,
  GetDataSourceUseCase,
  GetDataSourceStatusUseCase,
  TestDataSourceConnectionUseCase,
  PauseDataSourceUseCase,
  ResumeDataSourceUseCase,
  DeleteDataSourceUseCase,
  RegisterConnectorUseCase,
  RotateDataSourceCredentialUseCase,
  DiscoverDataSourceSchemaUseCase,
  UpdateDataSourceSelectionUseCase,
  GetDataSourceSelectionUseCase,
  ConnectorHeartbeatUseCase,
  GetConnectorWorkUseCase,
  IngestConnectorBatchUseCase,
  ReportConnectorDiscoveryUseCase,
  ListSyncDeadLettersUseCase,
  ResolveSyncDeadLetterUseCase,
  ResetDataSourceSyncUseCase,
  ReplaySyncDeadLettersUseCase,
  BackfillClickHouseUseCase,
  EnqueueClickHouseBackfillUseCase,
  EnqueueSyncDeadLetterReplayUseCase,
];

@Module({
  imports: [
    InfrastructureModule,
    AuditModule,
    ClickHouseModule,
    BullModule.registerQueue({ name: QueueName.ClickHouseBackfill }),
    BullModule.registerQueue({ name: QueueName.SyncMaintenance }),
  ],
  providers: [...useCases, RunClickHouseBackfillQueueUseCase, RunSyncDeadLetterReplayQueueUseCase],
  exports: useCases,
})

export class DataSourceModule {}
