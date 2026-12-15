# PostgreSQL customer data source registration

**Status:** MVP. This is a customer data source feature. The separate SaaS API control-plane database is also PostgreSQL, but is not registered as a customer source.

## Goal

Let an authorized customer register and validate a PostgreSQL source without exposing the source to public inbound access or disclosing credentials.

## Primary user

Workspace owner or administrator with permission to manage data sources.

## User flow

1. The user starts adding a PostgreSQL source and sees the required network and least-privilege setup guidance.
2. The user supplies source connection details or provisions a connector identity, depending on the selected deployment mode.
3. The platform validates the request, stores secrets securely, and asks the connector to test reachability and permissions.
4. The user sees a clear pending, healthy, or failed state with a safe diagnostic and next step.
5. The user can pause, rotate credentials, retest, or remove the source.

## Functional requirements

- Store non-secret source metadata separately from encrypted credentials.
- Never return a stored secret after creation; redact it from logs, traces, error messages, and audit payloads.
- Verify PostgreSQL connectivity, server/version compatibility, required privileges, and logical replication prerequisites when CDC is enabled.
- Prefer an outbound customer-side NestJS/TypeScript connector so customers do not need to open inbound database access.
- Bind every connector identity and credential to one organization and one source.
- Track lifecycle and health states such as `pending`, `testing`, `connected`, `degraded`, `paused`, and `failed`, with timestamps and safe failure reasons.
- Restrict connection testing and source administration to authorized roles and rate-limit repeated tests.
- Document supported PostgreSQL versions, TLS options, networking requirements, and required permissions.

## Proposed control-plane schema

### `data_sources`

| Column | Type | Requirements |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `organization_id` | UUID | Required FK; tenant scope |
| `name` | TEXT | Required, unique per organization |
| `engine` | TEXT | MVP values `postgresql`, `mongodb` |
| `connection_mode` | TEXT | MVP: `connector_agent`; direct mode only if explicitly enabled |
| `status` | TEXT | `pending`, `testing`, `connected`, `degraded`, `paused`, `failed`, `deleting` |
| `host`, `port`, `database_name` | TEXT, INT, TEXT | Metadata; avoid embedding credentials |
| `tls_mode` | TEXT | Require verified TLS in production |
| `credential_secret_ref` | TEXT | Reference to encrypted secret store, never secret value |
| `source_config` | JSONB | Versioned, validated engine-specific options; no plaintext secrets |
| `connector_id` | UUID | Nullable until paired |
| `last_tested_at`, `last_connected_at` | TIMESTAMPTZ | Nullable status timestamps |
| `safe_error_code` | TEXT | Nullable, allow-listed diagnostic code |
| `created_by` | UUID | User FK |
| `created_at`, `updated_at`, `deleted_at` | TIMESTAMPTZ | Lifecycle fields |

Recommended constraints/indexes: unique `(organization_id, name)` for active records; index `(organization_id, status)`; composite tenant-aware foreign keys for child records where practical. MongoDB-specific discovery and Change Stream behavior is defined in [mongodb-data-source.md](mongodb-data-source.md).

### `connector_instances`

| Column | Type | Requirements |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `organization_id`, `data_source_id` | UUID | Required tenant-scoped FKs |
| `status` | TEXT | `unpaired`, `online`, `offline`, `revoked` |
| `agent_version` | TEXT | Nullable until connected |
| `credential_ref` | TEXT | Hash/reference only; private credential stored separately |
| `last_heartbeat_at` | TIMESTAMPTZ | Nullable |
| `created_at`, `updated_at`, `revoked_at` | TIMESTAMPTZ | Lifecycle fields |

## API requirements

| Operation | Suggested route | Authorization / behavior |
| --- | --- | --- |
| Register source | `POST /organizations/:orgId/data-sources` | Owner/admin; validate and encrypt secret; return metadata only |
| List sources | `GET /organizations/:orgId/data-sources` | Active member; omit secret fields |
| Test connection | `POST /organizations/:orgId/data-sources/:sourceId/test` | Owner/admin; asynchronous status if connector is offline |
| Pause/resume | `POST /organizations/:orgId/data-sources/:sourceId/{pause,resume}` | Owner/admin; idempotent |
| Delete source | `DELETE /organizations/:orgId/data-sources/:sourceId` | Owner/admin; revoke connector and start retention policy |

Use standard error codes such as `SOURCE_UNREACHABLE`, `INVALID_CREDENTIALS`, `INSUFFICIENT_PRIVILEGES`, `TLS_REQUIRED`, and `CONNECTOR_OFFLINE`; never expose raw driver errors that may contain secrets.

## Security and failure cases

- Invalid credentials or network timeouts produce actionable but non-sensitive errors.
- Secrets are encrypted at rest using managed key material; key rotation procedures are documented.
- Use TLS certificate verification; do not silently downgrade to an insecure connection.
- A revoked or rotated credential invalidates future connector use.
- Source removal stops sync and begins the configured data-retention/deletion flow; the UI makes the impact clear before confirmation.
- Do not log SQL parameters or source record contents during connection tests.

## Capabilities

- Register connection metadata and credentials without exposing secrets in logs or responses.
- Test connectivity and show actionable connection status.
- Require a read-only, least-privilege source account and encrypted connections.
- Support connector registration/identity and health status.

## Acceptance criteria

- The customer can test a connection and see success or a safe, useful error.
- Credentials are encrypted at rest and never returned in plaintext after submission.
- The source is scoped to one tenant and its authorized users.
- A connector cannot register itself to a different tenant by changing request fields.

## Out of scope for the initial version

- MySQL, SQL Server, REST API, file, and generic JDBC sources. MongoDB is covered by [its own source adapter spec](mongodb-data-source.md).
- Publicly reachable database connections as the default deployment approach.
