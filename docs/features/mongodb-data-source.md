# MongoDB customer data source (Mongoose adapter)

**Status:** MVP

## Goal

Allow a tenant to connect a MongoDB database as a customer data source. The separately deployed NestJS/TypeScript connector uses NestJS's `@nestjs/mongoose` integration to manage customer MongoDB connections. PostgreSQL remains the SaaS API's control-plane database and is not replaced by MongoDB.

## User flow

1. An authorized user registers a MongoDB source with a connection URI/secret, database scope, and display name.
2. The connector validates network access, TLS, authentication, MongoDB version/deployment type, and required privileges.
3. The connector discovers databases, collections, indexes, and observed document field paths/types within bounded limits.
4. The user chooses databases/collections and fields to synchronize, then reviews sensitive-field selection.
5. The connector takes an initial snapshot and starts Change Streams for selected scope.
6. The user monitors snapshot progress, stream health, lag, and whether a resnapshot is required.

## Mongoose implementation requirements

- Use `@nestjs/mongoose` and Mongoose connection lifecycle/configuration in the connector process.
- Customer collections are schema-on-read. Do not create fixed application Mongoose models for arbitrary customer collections; use the managed connection's database/collection and change-stream APIs for discovery and capture.
- Keep the connector's own local operational configuration separate from customer data and do not persist customer documents into an unrelated MongoDB database.
- Use separate connection instances/configuration per customer source, with bounded pools, timeouts, TLS verification, and explicit close/reconnect behavior.

NestJS's supported integration is documented at [NestJS MongoDB/Mongoose](https://docs.nestjs.com/data/mongodb).

## Functional requirements

- Support replica sets and sharded clusters where Change Streams are available. Standalone deployments may support a one-time snapshot only if explicitly offered, but cannot be marked continuously synchronized without CDC.
- Require least-privilege credentials scoped to selected databases/collections where MongoDB privileges permit; document `find` and `changeStream` requirements.
- Discover collection names and indexes; inspect a configurable, bounded sample to infer observed field paths and BSON types. Report that inference may not describe every document.
- Permit selecting/excluding collections and field paths; apply exclusions before data leaves the customer's network.
- Capture insert, update, replace, delete, and invalidate/drop/rename events with collection identity, document key, event time, and schema revision.
- Persist each Change Stream resume token as opaque binary/JSON-safe data; only advance it after the associated event batch is durably accepted.
- Keep the Change Stream pipeline/options stable for a checkpoint so the saved token remains usable.
- If the resume token falls outside retained oplog history, report `RESNAPSHOT_REQUIRED`; never silently restart from now and present the data as complete.
- Define update materialization: either store change history and build a current-state projection, or fetch full documents with clear consistency/permission behavior. Define delete tombstones and collection rename/drop handling.
- Do not assume relational joins, fixed schemas, or globally unique `_id` values across collections. Store source database, collection, and canonical BSON `_id` together.
- Handle BSON values deliberately (ObjectId, Decimal128, dates, binary, arrays, nested documents, and unsupported values) in the ClickHouse normalization contract.

## Proposed control-plane additions

The common `data_sources` table uses `engine = 'mongodb'`, `database_name`, connector identity, lifecycle status, and encrypted secret reference. Avoid storing the URI/password in cleartext.

Add source-specific configuration in a JSONB `source_config` with a validated versioned shape, for example:

```json
{
  "configVersion": 1,
  "databaseAllowlist": ["payments"],
  "changeStreamScope": "database",
  "tlsRequired": true
}
```

Selection/discovery records should include `organization_id`, `data_source_id`, discovery revision, database, collection, observed field path, BSON type set, selected flag, sensitivity/masking policy, and timestamps. Index tenant/source/revision/object identifiers. Do not store sampled document values in schema metadata.

## MongoDB source prerequisites and limitations

- Change Streams require a replica set or sharded cluster; the source's oplog must retain enough history to cover connector outages. Resume tokens identify stream positions and are resumable only while the corresponding history remains available. [MongoDB Change Streams](https://www.mongodb.com/docs/manual/changestreams/)
- MongoDB Node driver Change Streams support async iteration and explicit stream closure; connector lifecycle must close streams cleanly during pause/shutdown. [MongoDB Node.js driver guide](https://www.mongodb.com/docs/drivers/node/current/monitoring-and-logging/change-streams/)
- Time-series collections are not supported by MongoDB Change Streams; exclude them from continuous sync or document an alternative ingestion method.
- Change Stream events do not automatically guarantee full before/after document images. Treat pre/post-image support as optional and customer-configured; do not require it for the baseline MVP.
- A snapshot coordinated with Change Stream startup must avoid gaps. The exact strategy (start stream and buffer while snapshotting, or another consistent method) must be chosen and validated before production.

## Acceptance criteria

- The API can register, test, pause, resume, and remove a MongoDB source without returning its secret.
- A supported replica set/sharded cluster can be discovered and selected collections snapshot successfully.
- Change Stream events populate ClickHouse and resume from a durable token after connector restart.
- Duplicate event delivery is idempotent; inserts, updates, replacements, and deletes have documented analytical behavior.
- An unsupported standalone deployment or missing permissions yields a safe, actionable diagnostic.
- An expired token or missing history produces a visible resnapshot-required state.
- MongoDB source records, jobs, and queries remain tenant-isolated.
