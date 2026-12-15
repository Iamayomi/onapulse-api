# Data synchronization design

## Purpose

Reliable ingestion is the foundation for every dashboard, metric, alert and explanation. The NestJS/TypeScript connector supports two customer source types in the MVP: PostgreSQL and MongoDB. PostgreSQL is also the SaaS API's control-plane database, but that role is separate from PostgreSQL used as a customer data source. Both source adapters deliver selected data to ClickHouse through secure outbound connections.

## High-level flow

```text
Customer PostgreSQL (optional source) ── logical replication ─┐
Customer MongoDB (optional source) ───── Change Streams ─────┴─>
    NestJS/TypeScript connector (source adapters, read-only access, selection)
    -> initial snapshot and durable source-specific checkpoints
    -> authenticated ingestion endpoint
    -> validation, tenant routing, deduplication and schema handling
    -> ClickHouse analytical storage
    -> NestJS metric/query APIs
    -> dashboard, alerts and grounded explanations
```

The NestJS control plane owns organization, source configuration, permissions, connector registration, metric definitions and customer-facing APIs, persisted in the API's PostgreSQL database. The connector handles source-side capture. Redis/BullMQ is for operational jobs; it is not the CDC event transport.

## Initial snapshot and CDC lifecycle

1. Validate the source connection and source-specific capture prerequisites.
2. Discover metadata and synchronize only customer-selected tables and columns.
3. Establish a consistent snapshot boundary and record the matching PostgreSQL WAL position or MongoDB Change Stream resume position.
4. Copy the initial snapshot using bounded resources and report progress.
5. Apply changes from the recorded position/token and persist durable checkpoints.
6. Validate, route by tenant/source, deduplicate and load records into ClickHouse.
7. Report health, last checkpoint, freshness and lag; recover from interruptions from the last safe checkpoint.

The precise snapshot/replication coordination strategy must be specified and validated before implementation. It must avoid gaps between the snapshot and the CDC stream.

## Event and checkpoint requirements

Each delivered change should carry, at minimum:

- Contract version and stable event identifier.
- Tenant, source and table identifiers.
- Operation type and source transaction/position metadata.
- Schema version or enough schema metadata to interpret the record.
- Event time and capture time.
- Before/after values where supported and permitted by the selected mode.

Checkpoints must be durable, monotonic for the source stream, scoped to the tenant/source/connector, and advanced only after the corresponding data is safely accepted according to the delivery contract. Store PostgreSQL WAL positions and MongoDB resume tokens as opaque source-specific values; do not compare their ordering across engines. Processing must tolerate retries and duplicate delivery.

## Source adapter requirements

### PostgreSQL customer source

- Use read-only source access and validate logical replication/slot prerequisites when CDC is enabled.
- Coordinate snapshot and WAL position so no committed change is missed.
- Monitor replication-slot and WAL retention risk; support explicit recovery/resnapshot when history is unavailable.

### MongoDB customer source via Mongoose

- Use NestJS `@nestjs/mongoose`/Mongoose to manage the MongoDB connection in the connector. Source databases are customer-managed; do not define application-owned Mongoose schemas for customer collections. Discover collection/document fields dynamically and use the underlying collection/change-stream APIs through the managed connection.
- Support MongoDB deployments that provide Change Streams (replica sets or sharded clusters); fail connection validation with a clear explanation where the deployment is standalone or lacks required privileges.
- Discover databases/collections and sample or inspect documents within bounded limits. Since MongoDB documents are flexible, track observed field paths and BSON types by collection/schema revision; do not assume one fixed document schema.
- Capture inserts, updates, replacements, and deletes. Define how update events reconstruct the current document and how deletes produce tombstones in ClickHouse.
- Persist the opaque resume token only after corresponding events are durably accepted. Resume with the same watch scope/options; if oplog history no longer supports the token, mark recovery required and resnapshot.
- Configure least-privilege `find` and `changeStream` access limited to selected databases/collections where possible. Never request cluster-wide permissions by default.
- Expose MongoDB source health, stream lag, last accepted resume token timestamp where available, and recovery status.

NestJS documents its Mongoose integration through `@nestjs/mongoose` and `MongooseModule`; MongoDB documents Change Streams as available on replica sets and sharded clusters, with event resume tokens and oplog-history requirements. See [NestJS MongoDB integration](https://docs.nestjs.com/data/mongodb), [MongoDB Change Streams](https://www.mongodb.com/docs/manual/changestreams/), and [MongoDB Node.js Change Streams](https://www.mongodb.com/docs/drivers/node/current/monitoring-and-logging/change-streams/).

## Failure and recovery behavior

- Retry transient network/storage failures with bounded backoff and visible status.
- Do not silently skip records that fail validation; retain safe metadata and route them to an inspectable failure path.
- Handle restarts by resuming from a safe checkpoint.
- Detect incompatible schema changes and pause or quarantine affected data with an actionable status.
- Monitor connector liveness, CDC lag, queue/storage pressure, PostgreSQL replication-slot/WAL retention, and MongoDB oplog/resume-token recoverability.
- Define operator recovery and replay procedures before customer production use.

## Security and data boundaries

- Require read-only source access and TLS for source and ingestion connections.
- Store credentials encrypted and redact them from logs, traces, API errors and support views.
- Authenticate connector identity and bind it to one tenant and source.
- Apply tenant scope at ingestion and again at analytical query time; never rely on client-provided tenant IDs alone.
- Exclude or mask sensitive fields based on customer selection and access policy.
- Define retention, deletion, backup and data residency behavior before onboarding regulated production datasets.

## MVP scope and non-goals

- Support PostgreSQL and MongoDB customer sources in the MVP; PostgreSQL is also the separate API control-plane database.
- Prefer an outbound connector agent so customers do not need to expose a production database publicly.
- Store an analytical copy in ClickHouse; avoid repetitive analytical queries against the source.
- Defer additional database connectors and a separate event broker until workload or customer requirements justify them.
- Do not promise hard real-time latency until end-to-end behavior has been measured under representative load.
