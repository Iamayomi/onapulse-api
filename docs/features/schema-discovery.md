# Schema discovery and data selection

**Status:** MVP

## Goal

Show authorized users what is available in a connected PostgreSQL or MongoDB source and let them choose exactly which tables/collections and columns/field paths the platform synchronizes. PostgreSQL has relational schema metadata; MongoDB field/type discovery is observational because documents can differ within a collection.

## User flow

1. After a source is connected, the user starts schema discovery.
2. The connector reads metadata only and returns schemas, tables, columns, types, keys, and supported change-capture information.
3. The user browses the inventory, searches for tables/columns, and marks data for inclusion or exclusion.
4. The user reviews sensitive-field warnings and saves the selection.
5. The platform records a versioned selection and applies it to the next sync operation, clearly identifying any required resnapshot.

## Functional requirements

- Discover metadata without reading full table contents as part of the discovery operation.
- Record discovery time and source schema/version so stale metadata can be identified.
- Display schema/table/column names, types, nullable/key information where available, and whether the table can be captured incrementally.
- Allow table and column selection; default to no customer data replication until the customer confirms a selection.
- Let customers exclude or mask configured sensitive columns. Excluded values must not be sent to the ingestion service.
- Keep an auditable history of selection changes and the actor who made them.
- Detect additions, removals, and incompatible type changes after initial discovery.
- Explain whether a selection change can apply incrementally or needs a new snapshot.
- Scope metadata visibility and changes to the owning tenant and authorized roles.

## Proposed control-plane schema

### `source_schemas`

| Column | Type | Requirements |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `organization_id`, `data_source_id` | UUID | Tenant-scoped FKs |
| `version` | INT | Monotonically increasing per source |
| `status` | TEXT | `running`, `complete`, `failed`, `stale` |
| `discovered_at` | TIMESTAMPTZ | Required on successful discovery |
| `schema_fingerprint` | TEXT | Stable hash of normalized metadata |
| `safe_error_code` | TEXT | Nullable |

### `source_objects`

| Column | Type | Requirements |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `organization_id`, `data_source_id`, `schema_id` | UUID | Tenant-scoped FKs |
| `schema_name`, `object_name` | TEXT | Source identifiers; preserve exact case |
| `object_type` | TEXT | MVP supports base tables |
| `replication_supported` | BOOLEAN | Discovery result |
| `primary_key_columns` | JSONB | Ordered list; metadata only |
| `selected` | BOOLEAN | Defaults false |
| `created_at`, `updated_at` | TIMESTAMPTZ | Required |

Unique key: `(schema_id, schema_name, object_name)`. Child table `source_columns` stores `id`, tenant/source/object IDs, `column_name`, `ordinal`, `source_type`, `nullable`, `key_role`, `sensitivity` (`unknown`, `standard`, `sensitive`), `selected`, optional `masking_policy`, and timestamps. Metadata must not contain source row values.

### `selection_revisions`

Store immutable revisions with `id`, `organization_id`, `data_source_id`, `revision`, `created_by`, `created_at`, `change_summary`, and a normalized JSON snapshot of selected objects/columns. Keep active revision pointer on the source or a dedicated state row.

## Selection validation requirements

- Reject selected columns whose parent table is not selected.
- Require a stable key or an explicitly supported keyless-table strategy before enabling CDC.
- Validate PostgreSQL type compatibility with the ingestion contract and ClickHouse mapping.
- Warn when removing a previously synchronized field; specify whether stored history is retained or deleted.
- Applying a new selection revision is atomic from the control plane's perspective and identifies the effective source position/time.

## Security and failure cases

- If discovery fails, preserve the last successful inventory and mark it stale rather than replacing it with an empty result.
- Do not expose schemas from another connection or tenant.
- Warn or block where a table lacks a stable key needed for reliable CDC handling.
- Handle large schemas with pagination/search and bounded metadata requests.
- Sensitive-column detection is advisory; customer selection and policy remain explicit and auditable.

## Capabilities

- Discover PostgreSQL schemas/tables/columns/types/keys and MongoDB databases/collections/indexes/observed field paths/BSON types.
- Let users select tables or collections and columns or document field paths for replication.
- Identify sensitive columns and provide masking/exclusion controls.
- Detect and report source schema changes.

## Acceptance criteria

- Discovered metadata is visible only to authorized users in the owning tenant.
- A customer can change the selected replication scope with a recorded audit event.
- Unsupported or unsafe selections produce a clear status rather than silent omission.
- Applying a changed selection reports its effect on sync state and historical data.
- MongoDB discovery marks inferred field paths as observed metadata, not a guaranteed schema for every document.

## Out of scope for the initial version

- Automatic semantic interpretation of arbitrary schemas.
- Automatic replication of every table by default.
