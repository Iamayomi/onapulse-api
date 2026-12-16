# Implementation tasks

This is the proposed build order for the MVP. Check items off as they are completed and update the plan when implementation reveals new constraints.

## Phase 0 — Product and technical foundation

- [ ] Confirm the initial customer profile and validate the fintech/payment use case with prospective users.
- [ ] Define the MVP metric glossary, including revenue, refund, settlement, failure and currency semantics.
- [ ] Define the industry-pack contract: versioned starter metrics and validation rules mapped by each customer to its own source schema.
- [ ] Write the PostgreSQL- and MongoDB-to-ClickHouse data flows and shared connector protocol, including versioned event/checkpoint contracts.
- [ ] Set initial freshness/latency objectives as measurable targets, then validate them with representative source data.
- [ ] Decide deployment environments, secret management, encryption keys and tenant data separation model.

## Phase 1 — SaaS control plane

- [x] Set up the NestJS modular monolith and shared configuration/logging conventions.
- [x] Set up PostgreSQL schema and migrations for organizations, users, memberships, roles and audit events.
- [~] Implement authentication, organization context and authorization guards. _(Auth implemented: register/login/refresh/logout, 6-letter email OTP verify/resend, forgot/reset/change password, Google/GitHub/Apple sign-in with device/new-IP security signals and session revocation. Organization context guard/decorator implemented (`OrganizationContextGuard` + `@OrgRoles`/`@OrgContext`/`@OrgId`): tenant context is resolved from route/header org ID but access is derived only from an active membership (deny-by-default, generic denial for missing/mismatched tenant). Org-scoped HTTP routes enforce tenant context/roles. Missing: organization-selection UX/session context beyond membership-scoped endpoints; worker/job authorization re-checks when jobs exist.)_
- [~] Add tenant-scoped repositories and verify all resource lookups enforce organization ownership. _(Org/membership/audit repos + membership-derived domain use cases/policy exist and deny access without an active membership; organization HTTP controllers enforce context via guard. Owner-invariant mutations (create org+owner, revoke/remove member, role change, ownership transfer) are enforced atomically in DB transactions/row locks. Tenant-owned business resources (sources/metrics/alerts/reports) are not modeled yet.)_
- [ ] Build initial Next.js workspace and sign-in flows.
- [~] Add Docker-based local development for the API, web app, PostgreSQL, ClickHouse and Redis. _(Dockerfile + docker-compose for API + PostgreSQL + Redis + ClickHouse; real `/api/v1/health` endpoint added and Docker API healthcheck points to it. Next.js web app not scaffolded/included yet.)_

## Phase 2 — Data source and connector foundation (complete for MVP baseline)

- [x] Define versioned API contracts for source registration, connector identity, health and sync status. _(Engines: `postgresql|mongodb|mysql|mssql`. Org-scoped CRUD/test/pause/resume/rotate/discover/selection/delete endpoints + connector register/status/heartbeat/work/events/discovery contracts added. Responses expose safe `status`/`safe_error_code`, freshness/lag/checkpoint/run/dead-letter status; secrets never returned.)_
- [x] Implement encrypted credential storage and redaction rules. _(AES-256-GCM encrypted `source_credentials` keyed by `ENCRYPTION_KEY`; secrets accepted only at register/rotate and never returned (`has_credential` only). Connector credential returned once; only hash ref stored. Config sanitized to drop secret-like keys. Logs/audit store metadata only.)_
- [x] Implement PostgreSQL customer-source connection validation with least-privilege guidance. _(Validates reachability/auth/TLS, version (12+), CONNECT/USAGE privilege, and reports wal_level/replication role/max_replication_slots CDC-readiness signal with safe errors/guidance. Dedicated connector-runtime publication/slot ownership checks remain runtime follow-up.)_
- [x] Implement MongoDB source connection validation through the NestJS/Mongoose connector path. _(Safe reachability/TLS/replica-set-or-sharded/version/read-auth signal via MongoDB driver when available (optional dep). Connector runtime handles discovery/snapshot/change-stream lifecycle; full NestJS Mongoose module packaging not required for MVP.)_
- [x] Implement MySQL/MSSQL source connection validation. _(Validates connectivity/version/basic query via optional `mysql2`/`mssql` drivers with safe errors. MySQL reports log_bin/binlog_format ROW readiness signal; MSSQL performs best-effort encrypted-connection probe. Deeper native CDC/Agent/log-reader validation remains connector-runtime follow-up.)_
- [x] Build the NestJS/TypeScript connector process with secure outbound registration. _(Control plane issues one-time connector credential (hash-only stored). NestJS connector runtime (`src/connector/*`, `npm run connector:agent` / `start:connector`) runs outbound, heartbeats, fetches work, reports metadata discovery, and posts idempotent batches. Native WAL/binlog/SQL Agent readers remain a follow-up.)_
- [x] Implement schema discovery and table/column selection for PostgreSQL. _(Control-plane `POST /:dataSourceId/discover` (PostgreSQL/MySQL/MSSQL metadata-only via information_schema) + persisted `data_source_selections` + `GET/POST /:dataSourceId/selection` for selected tables/columns and sensitive-field rules. Connector agent also reports discovered schema metadata.)_
- [x] Implement MongoDB database/collection/field discovery and selection. _(Connector runtime discovers collections/observed field paths (bounded, metadata-only) and reports via `POST /connectors/:id/discovery`; control plane stores metadata and selection/sensitive-field rules via `/selection`. Requires `mongodb` driver + reachable source.)_
- [x] Enforce tenant-scoped data selection, sensitive-field exclusion and audit events. _(All data-source routes org-membership scoped via `OrganizationContextGuard` and role-gated for mutations. Secrets never returned; audit events recorded for create/test/pause/resume/delete/credential-rotate/connector-register/discover/selection-updated. Ingest enforces default-deny selection, selected-column projection (when configured), and sensitive-field exclude/mask before storing/projecting/sinking events.)_

## Phase 3 — Reliable snapshot and CDC pipeline

- [~] Implement source validation, version checks and CDC prerequisite checks. _(Control-plane: Postgres (version/wal_level/replication role/slot signal), Mongo (version/replica-set or sharded), MySQL (version + binlog ROW/log_bin signal), MSSQL (version + best-effort encrypted-connection probe + CDC/Agent-readiness signal) with safe errors. Schema drift is detected via discovered `schema_hash`; when drift affects a source with a confirmed selection, discovery marks source `degraded` with `SCHEMA_DRIFT_DETECTED`. Full connector-side slot/publication/oplog-history checks remain runtime follow-up.)_
- [~] Implement a consistent PostgreSQL initial snapshot with bounded backfill. _(Connector runtime snapshots selected SQL tables/Mongo collections in resumable bounded batches (OFFSET/skip + LIMIT) with `snapshotDone/snapshotOffset` checkpoints and idempotent event IDs; checkpoint reset endpoint allows controlled resnapshot. For Postgres logical mode, connector captures snapshot LSN boundary and logical consumer can start from snapshot LSN. Best-effort slot/publication auto-provisioning exists when `source_config.autoProvisionLogical=true` (requires DB privileges). Full WAL-position-consistent snapshot+slot handoff still pending.)_
- [~] Implement logical-replication streaming with durable PostgreSQL checkpoints. _(Durable checkpoint storage + idempotent ingest endpoint exist; connector runtime performs cursor-based incremental polling CDC with per-stream checkpoints and schema-hash tracking. Optional Postgres logical mode (`source_config.cdcMode=logical_slot` + `logicalSlot`) consumes via `pg-logical-replication` when installed and checkpoints LSN; optional best-effort slot/publication auto-provisioning is available when `autoProvisionLogical=true`. Full native slot/publication management + no-gap WAL snapshot handoff remain pending.)_
- [x] Implement MongoDB initial snapshot for selected collections with bounded sampling/backfill. _(Connector runtime snapshots selected collections in bounded batches and reports checkpoints; control-plane stores selection/discovery metadata.)_
- [x] Implement MongoDB Change Streams ingestion with durable resume tokens. _(Connector runtime consumes Change Streams (when `mongodb` driver available, replica set/sharded) and posts resume-token checkpoints; control plane stores checkpoints idempotently. Long-running production resume/reconnect hardening still recommended.)_
- [~] Implement event normalization, type mapping and schema/version handling for PostgreSQL and MongoDB. _(Normalized event envelope enforced; selection/column projection + sensitive-field rules applied. Contract fields stored (`contract_version`, `source_position`, `schema_version`, `source_event_time`) plus `mapped_payload` + current-state upsert + schema_hash drift tracking/degraded status. Full per-source type/schema-evolution mapping and full ClickHouse analytics models still pending.)_
- [x] Implement idempotent delivery, deduplication and safe retry behavior. _(ingested_events unique (org,source,event_id) + insert-or-ignore dedupe; checkpoints advanced after accepted batch. Per-event dead-letter capture (`sync_dead_letters`, raw_event + replay_count), list/resolve/replay endpoints, and `POST /:dataSourceId/sync/reset` (checkpoint reset for resnapshot) added.)_
- [x] Implement a CDC status surface for freshness, lag, and last source-specific checkpoint. _(`GET /:dataSourceId/status` returns connector state, heartbeat age, per-checkpoint lag, freshness summary, latest run, dead-letter count, and schema drift signal. Deep WAL slot/binlog/SQL Agent/resume-token health remains limited until native log-reader connectors report it.)_
- [~] Load normalized events and current-state models into ClickHouse. _(Control plane stores normalized history + current-state in Postgres and best-effort sinks to ClickHouse (`ingested_events`, `current_state`) via `ClickHouseService` when `CLICKHOUSE_URL/HOST` is configured (`@clickhouse/client` optional). Event contract carries `contract_version`/`source_position`/`schema_version`. Operator endpoints enqueue BullMQ jobs for chunked idempotent Postgres->ClickHouse backfill (`POST /:id/sync/backfill-clickhouse`) and dead-letter replay (`POST /:id/dead-letters/replay`), with scheduled scan workers for both (`CLICKHOUSE_BACKFILL_*`, `SYNC_DEAD_LETTER_REPLAY_*`; Redis/BullMQ required). Dead-letter replay scan enqueues only sources with unresolved dead letters. Real worker runtime/deployment validation and full analytics model still pending.)_

## Phase 4 — Metrics and first dashboard

- [ ] Define a versioned semantic metric model for source mapping, filters, aggregation, currency and time zone.
- [ ] Define starter metric templates and a typed, allow-listed rule format for customer status, refund, amount, currency, and time-field mappings.
- [ ] Implement draft, preview, reconciliation, publish, immutable versioning, and `needs_review` behavior for customer-defined metric rules.
- [ ] Detect source-schema changes that affect mappings and require customer review before recalculating affected metrics.
- [ ] Implement core transaction, revenue, failure, refund and settlement calculations in ClickHouse/SQL.
- [ ] Implement decimal-safe financial calculations and explicit currency handling.
- [ ] Add metric validation/reconciliation views so customers can verify definitions against source totals.
- [ ] Add data-quality classifications for unknown statuses, missing required values, duplicates, stale inputs, and schema-review requirements.
- [ ] Build dashboard APIs with tenant, role, date-range and query-cost controls.
- [ ] Build the first financial dashboard and historical comparisons in Next.js.
- [ ] Add live dashboard refresh after analytics data is available.

## Phase 5 — Alerts and operational readiness

- [ ] Use Redis + BullMQ for connection tests, scheduled synchronization support, alert evaluation and report jobs.
- [ ] Add configurable threshold rules and idempotent alert generation.
- [ ] Add email/report delivery integration and delivery history when the initial channel is selected.
- [ ] Add structured logs, metrics and traces across API, connector, processing and jobs.
- [ ] Define retention, deletion, backup and disaster-recovery procedures.
- [ ] Review tenant isolation, credential handling, sensitive data exposure and auditability.
- [ ] Load-test snapshot, CDC lag, analytical queries and tenant workload isolation.
- [ ] Prepare deployment and rollback procedures for the initial production environment.

## Phase 6 — AI explanations and product expansion

- [ ] Add natural-language questions over approved metrics through controlled, permission-checked tools.
- [ ] Require answers to cite metric definitions, periods and supporting calculated values.
- [ ] Validate explanations against known financial scenarios and ambiguity cases.
- [ ] Reassess whether additional sources, Redpanda, Python statistical analysis or dedicated data planes are justified by customer demand and measured load.

## Definition of MVP readiness

- A tenant can connect PostgreSQL and MongoDB customer sources with least-privilege credentials; PostgreSQL used by the SaaS API remains a separate control-plane database.
- Snapshot and CDC paths for both source engines populate ClickHouse with observable progress and durable source-specific checkpoints.
- A restart, duplicate event, temporary outage and supported schema change do not silently corrupt or lose data.
- The customer can view a small set of explicitly defined, reconciled financial metrics with freshness information.
- Tenant isolation, secret protection, audit records, retention/deletion and backup responsibilities are documented and reviewed.
