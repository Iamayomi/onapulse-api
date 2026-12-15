# Initial snapshot and continuous synchronization

**Status:** Core MVP capability

## Goal

Populate the analytical store with the customer's selected PostgreSQL data and keep it current through a restart-safe snapshot and change-data-capture (CDC) pipeline.

## Primary user

Workspace administrator configures and monitors sync. Platform operators investigate reliability and capacity issues.

## User flow

1. The user starts synchronization for a connected source with an approved table/column selection.
2. The platform validates prerequisites and explains any permission or replication configuration that is missing.
3. The connector creates a consistent snapshot boundary, copies selected rows, and reports progress.
4. The connector streams subsequent changes and advances durable checkpoints after safe acceptance.
5. The dashboard shows snapshot status, last checkpoint, data freshness, and lag.
6. On interruption, the connector resumes safely or reports that a resnapshot is needed; it never silently reports healthy while behind or incomplete.

## Functional requirements

- Coordinate a consistent initial snapshot with the logical replication position so changes are neither missed nor double-counted without idempotent handling.
- Stream only selected tables and columns; apply sensitive-field exclusions before outbound transmission.
- Include tenant, source, table, operation, stable event identity, schema/contract version, source position, and relevant timestamps in the ingestion contract.
- Persist checkpoints durably and scope them to connector, source, and stream. Advance a checkpoint only when data has been accepted according to the delivery contract.
- Make ingestion and ClickHouse writes idempotent or otherwise ensure duplicate delivery has no duplicate analytical effect.
- Bound memory, disk buffering, network concurrency, and source load. Expose backpressure rather than allowing unbounded buffering.
- Retry transient failures with bounded backoff. Distinguish retryable from permanent errors.
- Preserve invalid/unprocessable event metadata in a tenant-safe inspection/dead-letter path without leaking sensitive payloads.
- Handle supported schema evolution explicitly; pause or quarantine incompatible changes and make the required action visible.
- Report state, progress, event throughput, last checkpoint, end-to-end freshness, and lag.
- Monitor PostgreSQL replication slot health and WAL retention; provide early warning and safe pause/recovery actions.
- Support pause, resume, and stop actions with clear behavior for checkpoints and retained analytical data.

## Reliability and operational behavior

- A connector process restart resumes from its last durable safe checkpoint.
- Temporary ingestion or analytics-store outages cause bounded buffering/retries and visible degraded status.
- A lost or invalid replication position results in an explicit recovery/resnapshot state.
- Duplicate, delayed, or out-of-order delivery is handled according to source ordering metadata and documented table semantics.
- Sync status must distinguish snapshot progress from CDC streaming and report when data is incomplete.
- Operators can correlate failures to a source and tenant while logs avoid credentials and raw sensitive values.

## Proposed event contract

Use a versioned envelope independent of the transport implementation:

| Field | Type | Required meaning |
| --- | --- | --- |
| `event_id` | UUID/string | Stable unique delivery identity for deduplication |
| `contract_version` | integer | Envelope version |
| `organization_id`, `data_source_id` | UUID | Authenticated tenant/source scope |
| `schema_name`, `table_name` | string | Source object identity |
| `operation` | enum | `snapshot`, `insert`, `update`, `delete`, `tombstone` |
| `source_position` | structured string/object | PostgreSQL WAL/replication ordering position |
| `transaction_id`, `transaction_order` | optional string/integer | Preserve ordering/context when available |
| `schema_version` | integer/string | Link to discovered source schema revision |
| `occurred_at`, `captured_at` | RFC 3339 timestamp | Source and connector timestamps |
| `primary_key` | object | Key fields for upsert/deduplication |
| `before`, `after` | object/null | Selected and permitted column values only |

The ingestion endpoint must derive tenant authorization from connector credentials and verify the envelope source IDs against that identity. Payload validation must be versioned and reject unknown incompatible versions safely.

## Proposed ClickHouse analytical schema

Initial raw replicated table (logical design; partition/order keys require workload validation):

| Column | Type | Purpose |
| --- | --- | --- |
| `organization_id` | UUID | Tenant scope |
| `data_source_id` | UUID | Source scope |
| `schema_name`, `table_name` | LowCardinality(String) | Source object |
| `event_id` | UUID | Idempotency/deduplication key |
| `operation` | LowCardinality(String) | Change type |
| `source_position` | String | Ordering/checkpoint metadata |
| `schema_version` | UInt32 | Schema interpretation |
| `source_pk` | String | Canonical primary-key representation |
| `row_data` | String/JSON representation | Selected fields, subject to type mapping and sensitive-field policy |
| `source_event_time`, `ingested_at` | DateTime64(3, 'UTC') | Source/capture timing |

Do not assume ClickHouse enforces relational tenant constraints. Every query must include tenant/source scope in server-generated predicates, and table partition/order keys must not substitute for authorization. Define deletion and replacement semantics for updates/deletes before using raw event history as current-state data. A typed current-state table or materialized projection may be added per source table after validating query patterns.

## Proposed sync state schema

`sync_runs`: `id`, `organization_id`, `data_source_id`, `selection_revision`, `mode` (`snapshot`/`cdc`/`resnapshot`), `status`, `started_at`, `finished_at`, `rows_copied`, `last_safe_position`, `safe_error_code`, `created_at`.

`sync_checkpoints`: unique `(organization_id, data_source_id, stream_id)` plus `connector_id`, `position`, `updated_at`, and `version`. Updates must be compare-and-swap/transactional to prevent an older worker regressing the position.

`ingestion_failures`: tenant/source/run IDs, event identity/position, safe error code, retry count, first/last seen timestamps, and redacted diagnostic metadata. Raw failed payload retention must be bounded and policy-controlled.

## Ingestion API / protocol requirements

- Connector enrollment and event delivery use authenticated TLS; rotate/revoke credentials.
- Batch requests are bounded by event count and byte size and acknowledge only accepted events/checkpoints.
- Define backpressure responses and retry behavior; connectors must not advance source offsets on a rejected batch.
- Support heartbeat/status reporting and connector version compatibility.
- Make replay/retry idempotent using event IDs and source position; document ordering guarantees per source/table.

## Initial engineering targets

The architecture discussion proposed seconds-level freshness, but this is not yet an SLA. Measure end-to-end time from source commit through dashboard availability using representative data, then agree on targets for snapshot throughput, steady-state lag, recovery time, and supported source load.

## Capabilities

- Perform a consistent initial snapshot of selected data.
- Continue with PostgreSQL logical replication/CDC and durable checkpoints.
- Retry safely, deduplicate deliveries, expose progress/lag, and recover from restarts.
- Detect schema evolution and route invalid/unprocessable records to an inspectable failure path.
- Provide connector health and WAL/replication-slot safeguards.

## Acceptance criteria

- Restarting a connector resumes from a durable checkpoint without silently skipping committed changes.
- Re-delivery does not create duplicate analytical effects.
- Operators and customers can see snapshot progress, last successful checkpoint, current health, and lag.
- Stalled replication raises an operational signal before WAL retention creates unacceptable source risk.
- A source outage or processing failure is visible as degraded/stopped state and does not masquerade as fresh data.

## Out of scope for the initial version

- Multi-source joins and cross-database transaction ordering.
- Redpanda/Kafka event transport unless measured throughput or replay needs require it.
- Guaranteed hard real-time processing or a contractual latency SLA before measurement.
