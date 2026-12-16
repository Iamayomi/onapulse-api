export enum AuditResourceType {
  DATA_SOURCE = "data_source",
  CONNECTOR = "connector",
  ORGANIZATION = "organization",
  ORGANIZATION_MEMBERSHIP = "organization_membership",
  USER = "user",
}

export enum AuditAction {
  DATA_SOURCE_CREATED = "data_source.created",
  DATA_SOURCE_CONNECTION_TESTED = "data_source.connection_tested",
  DATA_SOURCE_SCHEMA_DISCOVERED = "data_source.schema_discovered",
  DATA_SOURCE_SCHEMA_DISCOVERED_BY_CONNECTOR = "data_source.schema_discovered_by_connector",
  DATA_SOURCE_SELECTION_UPDATED = "data_source.selection_updated",
  DATA_SOURCE_PAUSED = "data_source.paused",
  DATA_SOURCE_RESUMED = "data_source.resumed",
  DATA_SOURCE_DELETED = "data_source.deleted",
  DATA_SOURCE_CREDENTIAL_ROTATED = "data_source.credential_rotated",
  DATA_SOURCE_SYNC_RESET = "data_source.sync_reset",
  DATA_SOURCE_DEAD_LETTER_RESOLVED = "data_source.dead_letter_resolved",
  DATA_SOURCE_DEAD_LETTERS_REPLAYED = "data_source.dead_letters_replayed",
  DATA_SOURCE_CLICKHOUSE_BACKFILL = "data_source.clickhouse_backfill",
  CONNECTOR_REGISTERED = "connector.registered",
  AUTH_LOGIN_SUCCESS = "auth.login.success",
  AUTH_LOGIN_NEW_DEVICE = "auth.login.new_device",
  AUTH_LOGIN_NEW_LOCATION = "auth.login.new_location",
}
