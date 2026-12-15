# Financial intelligence dashboard

**Status:** MVP

## Goal

Give authorized users a clear view of configured financial and transaction metrics, their change over time, and whether the underlying data is current and complete.

## User flow

1. The user opens a workspace dashboard and selects a time range.
2. The dashboard requests only metrics the user may access.
3. Metric cards and charts show values, comparisons, currency, definition/freshness context, and loading or incomplete states.
4. The user opens a metric for more detail or follows a related alert/report.
5. New analytics become visible through refresh or a WebSocket update when available.

## Functional requirements

- Provide an initial financial overview for transaction volume/value, configured revenue, failures, refunds, and settlements where source mappings exist.
- Support useful date ranges and day/week/month buckets with explicit timezone behavior.
- Show comparison values and percentage/direction changes only when the comparison is meaningful; handle zero or missing baselines explicitly.
- Display currency, metric definition version, last updated time, and stale/incomplete state.
- Avoid implying that a near-real-time value is complete when the source sync is delayed or snapshot is still running.
- Use server-side tenant and role authorization for every data request; frontend hiding is not authorization.
- Apply query timeouts, result-size limits, and caching policies that do not leak data across tenants.
- Use WebSockets for update notification where useful; provide polling/refresh fallback and reconnect behavior.
- Provide empty states that explain how to connect a source, select data, and configure metrics.

## Proposed dashboard/query schema

The MVP can use a fixed dashboard backed by metric definitions rather than a customizable layout system.

### `dashboard_preferences` (optional)

| Column | Type | Requirements |
| --- | --- | --- |
| `organization_id` | UUID | Tenant FK |
| `user_id` | UUID | User FK |
| `dashboard_key` | TEXT | MVP key such as `financial_overview` |
| `preferences` | JSONB | Validated display preferences only, no query expressions |
| `updated_at` | TIMESTAMPTZ | Required |

Primary key: `(organization_id, user_id, dashboard_key)`.

### Metric query response contract

Each result should include `metric_id`, `definition_version`, `label`, `value`, `unit`, `currency_code` (when monetary), `period_start`, `period_end`, `comparison_value` (optional), `change` (optional), `freshness_at`, `status` (`complete`, `stale`, `partial`, `unavailable`), and a user-safe explanation/status code. A time series returns ordered buckets with the same provenance.

## API requirements

- `GET /organizations/:orgId/dashboard/financial-overview?from=...&to=...&timezone=...` returns only authorized configured metrics.
- Validate range size, timezone, bucket interval, and requested metric IDs.
- Use server-calculated tenant predicates and parameterized queries; never concatenate client-provided SQL or identifiers.
- Cache keys include organization, authorization scope, metric definition version, time range, and freshness watermark.
- WebSocket notifications indicate that data changed; clients refetch authorized results rather than receiving unfiltered raw events.

## Error and edge states

- No source connected: explain the next setup action.
- Sync pending or snapshot incomplete: show progress and label values as incomplete or unavailable.
- Stale source: preserve last known values with an obvious last-updated time and degraded status.
- No configured metric: direct the user to map the relevant fields.
- Query timeout: show a recoverable error without exposing SQL or internal details.
- Unauthorized metric: do not disclose its existence or values.

## Capabilities

- Show configured financial metrics, transaction activity, and data freshness.
- Provide useful date ranges and historical comparisons.
- Update views when new analytics are available, using WebSockets where appropriate.
- Enforce tenant, role, and metric access rules in the API.

## Acceptance criteria

- Dashboard values agree with the approved metric definitions for the selected period.
- Users can distinguish stale or incomplete data from current results.
- Unauthorized users cannot query another tenant's metrics by changing request identifiers.
- Every displayed figure can be tied to a metric definition and data freshness state.

## Out of scope for the initial version

- Arbitrary user-built dashboard layout designer.
- Cross-tenant benchmarking or shared customer data comparisons.
