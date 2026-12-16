import {
  ConnectorStatus,
  DataSourceConnectionMode,
  DataSourceEngine,
  DataSourceStatus,
  DataSourceTlsMode,
} from "@/common";

export interface RegisterDataSourceInput {
  organizationId: string;
  actorUserId: string;
  name: string;
  engine: DataSourceEngine;
  connection_mode?: DataSourceConnectionMode;
  host?: string;
  port?: number;
  database_name?: string;
  tls_mode?: DataSourceTlsMode;
  /** Secret connection string/credential. Accepted at creation only; never returned. */
  credential?: string;
  /** Engine-specific, versioned options (no plaintext secrets). */
  source_config?: Record<string, unknown>;
  requestId?: string;
}

export interface DataSourceSafeView {
  id: string;
  organizationId: string;
  name: string;
  engine: DataSourceEngine;
  connection_mode: DataSourceConnectionMode;
  status: DataSourceStatus;
  host: string | null;
  port: number | null;
  database_name: string | null;
  tls_mode: DataSourceTlsMode | string;
  connector_id: string | null;
  last_tested_at: Date | null;
  last_connected_at: Date | null;
  last_sync_at: Date | null;
  safe_error_code: string | null;
  has_credential: boolean;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface TestDataSourceResult {
  source: DataSourceSafeView;
  ok: boolean;
  safe_error_code: string | null;
  message: string;
}

export interface ConnectorRegistrationResult {
  connector: {
    id: string;
    organizationId: string;
    dataSourceId: string;
    status: ConnectorStatus;
    agent_version: string | null;
    last_heartbeat_at: Date | null;
    created_at: Date;
  };
  /** Returned ONCE at registration so the agent can authenticate; never stored in cleartext. */
  connector_credential: string;
}
