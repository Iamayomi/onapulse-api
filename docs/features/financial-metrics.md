# Financial semantic metrics

**Status:** MVP — templates with customer customization

See [Customer metric customization](customer-metric-customization.md) for the full no-code rule workflow, bank/kobo example, rule vocabulary, lifecycle, and validation requirements.

## Goal

Turn customer-specific source tables and fields into explicit, reviewable financial metrics. Customers start with platform templates, map them to their own tables and fields, and configure business rules without writing code. A metric is a versioned business definition, not an assumption based on a column name.

## User flow

1. The user chooses a template such as successful payments, refunds, settled revenue, or completed deliveries.
2. The user selects a source table/collection and maps template concepts to discovered fields.
3. The user configures typed rules for status values, refund representation, amount format, currency, event time, and filters.
4. The platform validates the mapping and previews how records are classified, including matched, excluded, and invalid counts and aggregate totals.
5. The customer compares the preview with a trusted report or known total, adjusts the rules, and publishes a version.
6. Dashboards, alerts, and reports use the published version and display its definition, currency, period, and source freshness.
7. Later edits create a new version. If a mapped source field is removed or changes incompatibly, the metric moves to `needs_review` instead of silently changing meaning.

## Initial metric concepts

- Transaction count and value.
- Successful and failed transaction count/rate.
- Revenue and net revenue under customer-approved rules.
- Refunds, settlements, and outstanding balances.
- Period-over-period comparisons.

## Functional requirements

- A metric definition specifies its name, description, source/table mapping, field mapping, aggregation, filters, time field, timezone, currency, and version.
- Provide reviewed templates for common transaction concepts, but require customer confirmation of statuses and business meaning.
- Support no-code declarative rules in the MVP; customers should not need custom code or a plugin for ordinary source-field mapping.
- Bind mappings to discovered stable object/field IDs, not display names alone, so renames and schema changes are detectable.
- Support typed, allow-listed conditions such as equals, one-of, null checks, and bounded comparisons. Validate operators and values against source-field types.
- Let customers map source status values to platform concepts such as `SUCCESS`, `FAILED`, `PENDING`, `REFUNDED`, and `SETTLED`, while preserving original values.
- Let customers configure refund representation: negative amount, separate refund table/collection, linked reversal, or a supported template relationship. Prevent double subtraction when a source represents refunds more than once.
- Let customers specify amount representation: major-unit decimal, integer minor units, or explicit decimal scale. Never assume from `NGN` alone that the source stores kobo.
- Let customers set a source currency or map a currency field. Do not aggregate currencies without a configured conversion policy and rate source.
- Let customers choose the business time field (transaction time, settlement time, delivery completion time) and timezone.
- Provide preview/simulation before publishing, with matched/excluded/invalid counts and representative values where access policy allows.
- Support reconciliation against customer-entered expected totals or a selected source aggregate; make discrepancies visible.
- Draft edits must not change live results. Publishing requires an authorized user and creates an immutable version.
- Preserve author, publish time, change summary, source schema revision, effective time, and exact rule version used for every result.
- On source schema changes, invalidate or flag affected mappings and require customer review before calculating with changed semantics.
- Support sums, counts, rates, and time-bucketed comparisons needed for the initial dashboard.
- Use decimal-safe financial types and explicit currency. Do not sum different currencies without a defined conversion source, rate, and effective time.
- Distinguish transaction value, gross revenue, refunds, net revenue, settlement, outstanding balance, cash inflow, and profit.
- Expose freshness, definition version, and query period alongside each result.
- Enforce tenant and role permissions on metric creation, editing, preview, and query.
- Apply query limits and validate field/type/operator choices before executing analytical SQL.
- Record metric definition changes and the responsible actor in the audit history.

## Proposed metric definition schema

### `metric_definitions`

| Column | Type | Requirements |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `organization_id` | UUID | Required tenant FK |
| `data_source_id` | UUID | Required source FK |
| `metric_key` | TEXT | Stable tenant-unique key |
| `display_name`, `description` | TEXT | Required name; description optional |
| `metric_type` | TEXT | `count`, `amount`, `rate`, `balance` |
| `definition_version` | INT | Monotonically increasing per metric |
| `definition` | JSONB | Validated declarative mapping/rule tree, never raw executable SQL |
| `currency_code` | CHAR(3) | Required for monetary metrics |
| `timezone` | TEXT | IANA timezone; explicit default policy |
| `status` | TEXT | `draft`, `active`, `disabled`, `needs_review` |
| `created_by`, `updated_by` | UUID | User references |
| `created_at`, `updated_at` | TIMESTAMPTZ | Required |

Recommended uniqueness: `(organization_id, metric_key, definition_version)`; active-version selection must be unambiguous.

Example declarative definition (illustrative):

```json
{
  "templateKey": "settled_revenue",
  "sourceSchemaRevision": 4,
  "sourceObjectId": "uuid",
  "valueColumnId": "uuid",
  "timeColumnId": "uuid",
  "aggregation": "sum",
  "filters": [
    { "columnId": "uuid", "operator": "in", "value": ["SUCCESS", "SETTLED"] }
  ],
  "currency": "NGN",
  "amountFormat": { "kind": "minor_units", "scale": 2 },
  "refundPolicy": { "kind": "linked_reversal", "referenceColumnId": "uuid" },
  "timeZone": "Africa/Lagos"
}
```

The example's `scale: 2` means 100 minor units per major unit. This must be configured or confirmed by the customer. Preserve source values and use decimal-safe conversion for calculation and display.

### Example: bank stores NGN amounts in kobo

Suppose the customer has a `transactions` table with `amount_kobo`, `status`,
`transaction_type`, and `created_at`. The customer maps:

| Business meaning | Customer mapping/rule |
| --- | --- |
| Amount | `transactions.amount_kobo` |
| Currency | Fixed `NGN` |
| Amount representation | Integer minor units, scale `2` (100 kobo = ₦1) |
| Successful | `status IN ("SUCCESS", "SETTLED")` |
| Failed | `status IN ("FAILED", "DECLINED")` |
| Refund | `transaction_type = "REFUND"`, or a linked reversal rule selected by the customer |
| Event time | `created_at`, timezone `Africa/Lagos` |

The platform keeps the stored source amount intact. For display, `100000`
kobo becomes **₦1,000.00**; metric calculations use decimal-safe minor-unit
arithmetic. The customer previews the successful-payment and refund totals,
compares them with a trusted bank report, and publishes the rule version. A
different bank can map entirely different field names and status values to the
same metric template.

Only allow-listed operators, fields, aggregations, templates, and typed values are accepted. Resolve IDs against the tenant's active schema revision before generating parameterized ClickHouse queries. Do not accept customer SQL, JavaScript, shell commands, or executable plugins in the MVP rule builder.

### `metric_templates`

Platform-managed catalog with `template_key`, `version`, `display_name`, `description`, `metric_type`, required semantic inputs, allowed operators/aggregations, validation rules, and active status. Customers publish tenant-scoped definitions based on templates. Template updates never silently rewrite a customer's published metric.

### `metric_definition_versions`

Immutable history with `id`, `organization_id`, `metric_definition_id`, `version`, validated `definition` JSONB, `source_schema_revision`, status (`draft`, `published`, `needs_review`, `retired`), `created_by`, `published_by`, `change_summary`, `effective_at`, and timestamps. Enforce unique `(organization_id, metric_definition_id, version)` and one active published version per metric.

### `metric_results` (optional cache/materialization metadata)

If results are materialized, store tenant/source/metric/version IDs, bucket start, dimensions, decimal value, numerator/denominator where applicable, currency, source freshness watermark, computed time, and query version. Define a uniqueness key that prevents duplicated buckets. Do not make this cache the source of truth for the metric definition.

## API requirements

Provide tenant-scoped list/create/update/preview/reconcile/publish endpoints. Preview must be bounded by time range and rows scanned, return safe validation errors, and never accept arbitrary SQL. Editing a published metric creates a new version; it must not silently rewrite historical interpretation.

## Accuracy and ambiguity rules

- A metric cannot be labelled revenue or profit until its definition is explicit and approved by the customer.
- Missing fields, ambiguous statuses, unsupported currencies, or incomplete history produce a clear incomplete/unavailable state rather than a guessed value.
- Refund handling and settlement timing must be configured; do not assume a successful payment is settled revenue.
- Period comparisons use consistent timezone boundaries and disclose partial current periods.
- Reconciliation tools should let customers compare selected platform totals with trusted source totals.
- Source status values have no universal meaning until the customer maps them to a platform concept.
- Minor-unit scale is customer-configured; do not infer it from currency alone.
- A rule that cannot be evaluated deterministically is invalid for publication and identifies the ambiguous field/value.

## Acceptance criteria

- Metric definitions declare source fields, filters, aggregation, currency, and time basis.
- Revenue, cash inflow, profit, refunds, and settlement are not silently treated as interchangeable.
- Financial amounts use decimal-safe representations and currency is explicit.
- Results can be traced to a metric definition and data freshness timestamp.
- A definition with unresolved required mappings cannot be activated as a trusted financial metric.
- A customer can configure a common metric from a template without SQL/code, preview it, reconcile it, and publish an immutable version.
- Published results identify the exact rule version and source freshness used.
- An incompatible schema change flags affected metrics for review instead of silently changing their meaning.

## Out of scope for the initial version

- Arbitrary customer SQL, JavaScript, or executable plugins.
- Automatic accounting policy inference or universal chart-of-accounts support.
- Currency conversion without an explicitly configured rate source and policy.
