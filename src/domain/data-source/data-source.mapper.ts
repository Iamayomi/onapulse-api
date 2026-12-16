import { DataSource } from "@/infrastructure/database/data-source/data-source.entity";
import { DataSourceSafeView } from "./interface/data-source.interface";

export function toSafeDataSourceView(entity: DataSource): DataSourceSafeView {
  return {
    id: entity.id,
    organizationId: entity.organization_id,
    name: entity.name,
    engine: entity.engine,
    connection_mode: entity.connection_mode,
    status: entity.status,
    host: entity.host,
    port: entity.port,
    database_name: entity.database_name,
    tls_mode: entity.tls_mode,
    connector_id: entity.connector_id,
    last_tested_at: entity.last_tested_at ?? null,
    last_connected_at: entity.last_connected_at ?? null,
    last_sync_at: (entity as any).last_sync_at ?? null,
    safe_error_code: entity.safe_error_code ?? null,
    has_credential: !!entity.credential_secret_ref,
    created_by: entity.created_by ?? null,
    created_at: entity.created_at,
    updated_at: entity.updated_at,
  };
}
