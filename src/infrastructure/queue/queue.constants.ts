export enum QueueName {
  ClickHouseBackfill = 'clickhouse-backfill',
  SyncMaintenance = 'sync-maintenance',
}

export enum QueueJobName {
  ScanClickHouseBackfill = 'scan-clickhouse-backfill',
  BackfillDataSource = 'backfill-data-source',
  ScanSyncDeadLetters = 'scan-sync-dead-letters',
  ReplayDataSourceDeadLetters = 'replay-data-source-dead-letters',
}
