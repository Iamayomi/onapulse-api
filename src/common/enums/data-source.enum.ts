export enum DataSourceEngine {
  POSTGRESQL = "postgresql",
  MONGODB = "mongodb",
  MYSQL = "mysql",
  MSSQL = "mssql",
}

export enum DataSourceConnectionMode {
  CONNECTOR_AGENT = "connector_agent",
}

export enum DataSourceTlsMode {
  REQUIRE = "require",
  DISABLE = "disable",
}

export enum SensitiveFieldAction {
  EXCLUDE = "exclude",
  MASK = "mask",
}

export enum DataSourceStatus {
  PENDING = "pending",
  TESTING = "testing",
  CONNECTED = "connected",
  DEGRADED = "degraded",
  PAUSED = "paused",
  FAILED = "failed",
  DELETING = "deleting",
}

export enum ConnectorStatus {
  UNPAIRED = "unpaired",
  ONLINE = "online",
  OFFLINE = "offline",
  REVOKED = "revoked",
}

export enum DataSourceErrorCode {
  SOURCE_UNREACHABLE = "SOURCE_UNREACHABLE",
  INVALID_CREDENTIALS = "INVALID_CREDENTIALS",
  INSUFFICIENT_PRIVILEGES = "INSUFFICIENT_PRIVILEGES",
  TLS_REQUIRED = "TLS_REQUIRED",
  CONNECTOR_OFFLINE = "CONNECTOR_OFFLINE",
  UNSUPPORTED_VERSION = "UNSUPPORTED_VERSION",
  INVALID_CONFIGURATION = "INVALID_CONFIGURATION",
  SOURCE_NOT_READY_FOR_CDC = "SOURCE_NOT_READY_FOR_CDC",
  SCHEMA_DRIFT_DETECTED = "SCHEMA_DRIFT_DETECTED",
  REPLICATION_SLOT_MISSING = "REPLICATION_SLOT_MISSING",
}
