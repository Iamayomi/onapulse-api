# Operational observability and data lifecycle

**Status:** Required platform capability from the MVP

## Goal

Give the engineering team enough visibility to operate the platform reliably while giving customers clear control over retention, deletion, and access to their replicated data.

## Users

- **Platform operator:** monitors service health and investigates incidents with restricted, audited access.
- **Workspace owner/administrator:** views source and job health, manages data retention/deletion requests, and reviews relevant audit history.

## Functional requirements

- Capture structured logs, metrics, and traces for API, connector, ingestion, analytics, and background jobs.
- Measure sync freshness/lag, snapshot progress, event throughput, retries, failures, replication-slot/WAL risk, queue depth, query latency, and resource use.
- Propagate correlation IDs and tenant/source identifiers while excluding credentials, tokens, raw financial records, and sensitive column values.
- Provide health endpoints and operational dashboards/alerts for critical dependencies and processing paths.
- Record audit events for security-sensitive actions and administrative access; restrict audit visibility by role.
- Define retention periods for raw/curated data, logs, traces, job history, and audit records.
- Support tenant-scoped data deletion and source disconnection with a documented completion state and any required retention exception.
- Document encrypted backups, restore validation, recovery objectives, and separate procedures for PostgreSQL control data and ClickHouse analytics data.
- Meter connected sources, replicated volume, storage, query usage, and members for capacity planning and possible future billing.
- Restrict support/operator data access, require a reason where applicable, and audit access.

## Operational data schemas

### `job_executions`

Track `id`, tenant ID (nullable for platform tasks), job type, resource ID, idempotency key, status, attempt count, queued/started/finished timestamps, safe error code, and correlation ID. Unique idempotency key scope must include tenant and job type.

### `usage_daily`

Track tenant, UTC date, source count, ingested event/byte counts, stored bytes where available, query count/compute units, and member count. Use aggregated usage only; do not use it as a billing ledger until reconciliation requirements are defined.

### Retention/deletion requests

Track request ID, tenant, requester, scope (source/workspace/record class), requested and approved times, status, completion time, and safe outcome metadata. Deletion workflows need idempotent per-store tasks and an auditable completion report.

## Service-level and operational requirements

- Define SLOs only after baseline measurements; initially track API availability/latency, ingestion acceptance, end-to-end freshness, job completion, and recovery time.
- For each metric, document the source of truth, alert threshold, owner, and runbook.
- Define backup RPO/RTO targets before production onboarding and verify restores on a schedule.
- Separate operational logs/traces from customer analytics data and apply access/retention controls to both.

## Operational behavior

- A dependency outage is visible as degraded health and must not be reported as successful processing.
- Alerts for platform operators should identify the affected service/source and actionable context without exposing customer data.
- Data deletion should account for ClickHouse copies, replicas, caches, derived metrics, backups, and documented backup expiry behavior.
- Recovery procedures should be rehearsed before relying on backups for production recovery.

## Capabilities

- Capture structured logs, metrics, and traces for API, connector, and jobs.
- Monitor sync latency, failures, queue health, query load, and source replication health.
- Define retention, deletion, and backup/recovery procedures.
- Meter usage needed for capacity management and future subscription plans.

## Acceptance criteria

- Operators can correlate a sync or job failure to its tenant and source without logging secrets or raw sensitive data.
- Data retention/deletion behavior is documented and executable.
- Backup and recovery responsibilities are documented for control-plane and analytical data.
- Observability data does not contain credentials or unfiltered customer record payloads.

## Out of scope for the initial version

- Customer-managed observability integrations and custom data residency regions.
- Full enterprise usage-based billing implementation; basic usage metering is still needed for capacity planning.
