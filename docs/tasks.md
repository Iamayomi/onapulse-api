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
- [~] Implement authentication, organization context and authorization guards. _(Auth implemented: register/login/refresh/logout, 6-letter email OTP verify/resend, forgot/reset/change password, Google/GitHub/Apple sign-in with device/new-IP security signals and session revocation. Missing: organization-selection context propagation, tenant/organization HTTP guard + decorator, and org-scoped request enforcement on routes.)_
- [~] Add tenant-scoped repositories and verify all resource lookups enforce organization ownership. _(Org/membership/audit repos + membership-derived domain use cases/policy exist and deny access without an active membership; no organization/tenant-scoped HTTP controllers yet, and owner-invariant mutations are not enforced in DB transactions/row locks.)_
- [ ] Build initial Next.js workspace and sign-in flows.
- [~] Add Docker-based local development for the API, web app, PostgreSQL, ClickHouse and Redis. _(Dockerfile + docker-compose added for API + PostgreSQL + Redis; web app and ClickHouse are not included yet.)_

## Phase 2 — Data source and connector foundation

- [ ] Define versioned API contracts for source registration, connector identity, health and sync status.
- [ ] Implement encrypted credential storage and redaction from logs/errors.
- [ ] Implement PostgreSQL customer-source connection validation using least-privilege guidance.
- [ ] Implement MongoDB source validation through the NestJS Mongoose integration, including Change Stream prerequisites and scoped permissions.
- [ ] Build the NestJS/TypeScript connector process, configuration and secure outbound registration flow.
- [ ] Implement schema discovery and tenant-scoped table/column selection.
- [ ] Add sensitive-column exclusion/masking controls and audit events for configuration changes.

## Phase 3 — Reliable snapshot and CDC pipeline

- [ ] Select consistent snapshot strategies that coordinate safely with PostgreSQL WAL positions and MongoDB Change Stream resume positions.
- [ ] Implement snapshot extraction with bounded memory, progress reporting and restart behavior.
- [ ] Implement PostgreSQL logical replication capture for selected tables.
- [ ] Implement MongoDB collection snapshots and Change Stream capture for selected collections.
- [ ] Persist checkpoints and make event delivery/processing idempotent.
- [ ] Add retry/backoff, duplicate handling, schema versioning and a dead-letter/inspection path.
- [ ] Load replicated raw/curated records into tenant-safe ClickHouse structures.
- [ ] Expose sync status, freshness, lag and last checkpoint in the API and UI.
- [ ] Add PostgreSQL WAL/replication-slot and MongoDB oplog/resume-token monitoring with actionable recovery states.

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
