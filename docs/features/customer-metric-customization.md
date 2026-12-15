# Customer metric customization

**Status:** MVP

## Goal

Let each customer adapt platform metric templates to its own schema and business definitions without writing code. A bank storing NGN amounts in kobo, a fintech using provider-specific statuses, and a logistics company measuring completed deliveries should be able to configure their own mappings and rules while using shared platform calculations.

## Customer workflow

1. Choose a template such as successful payments, refunds, settled revenue, transaction failures, or completed deliveries.
2. Choose the source table/collection and map semantic fields such as amount, status, event time, currency, refund reference, or delivery state.
3. Define the customer's accepted source values and conditions using typed rule controls.
4. Set units, currency, timezone, and any supported relationship between records.
5. Preview classifications and totals, inspect excluded/invalid counts, and compare with a trusted customer report.
6. Save as a draft, then publish after an authorized customer review.
7. Edit later by creating a new version. Existing results retain the definition/version that produced them.

## Example: bank stores NGN in kobo

| Setting | Customer configuration |
| --- | --- |
| Amount field | `transactions.amount_kobo` |
| Currency | Fixed `NGN` |
| Amount representation | Integer minor units; scale `2` (100 kobo = ₦1) |
| Successful statuses | `SUCCESS`, `SETTLED` |
| Failed statuses | `FAILED`, `DECLINED` |
| Refund representation | `transaction_type = REFUND` or a configured linked reversal |
| Event time | `created_at`, timezone `Africa/Lagos` |

The source value `100000` remains unchanged and represents ₦1,000.00 for display. Calculations use decimal-safe arithmetic. A different customer can map its own field names/statuses to the same template. Currency alone does not tell the system whether amounts are stored in major or minor units.

## Rule model

Customer definitions are declarative data, not executable code. The MVP rule vocabulary may include:

- Typed field mapping by discovered object/field ID and schema revision.
- Conditions: equals, one-of, null/not-null, and bounded numeric/date comparisons.
- Boolean groups with explicit `all`/`any` semantics and bounded nesting.
- Status mapping to standard concepts such as `SUCCESS`, `FAILED`, `PENDING`, `REFUNDED`, and `SETTLED`.
- Amount format: major-unit decimal or minor-unit integer with explicit scale.
- Currency: fixed currency or a mapped currency field.
- Time field and IANA timezone.
- Refund policy: negative amount, separate object, linked reversal, or none.
- Metric-specific filters and aggregation selected from supported templates.

Do not allow raw SQL, JavaScript, shell commands, arbitrary function calls, or executable plugins in the MVP. Plugins can be considered later for transformations that cannot be expressed by the validated rule model; they would require separate sandboxing, resource limits, permissions, versioning, and review.

## Lifecycle and data model

Use platform-managed `metric_templates` and tenant-owned immutable `metric_definition_versions`:

- Template: key, version, display information, metric type, required semantic inputs, allowed conditions/aggregations, and validation rules.
- Customer metric: tenant, data source, stable metric key, display name, and active published version reference.
- Definition version: tenant metric, sequence/version, template key/version, source schema revision, field mappings, rules, unit/currency/timezone settings, state, author, publisher, change summary, effective time, and timestamps.
- Preview/reconciliation run: tenant and definition version, bounded period, counts/totals, source freshness watermark, status, and safe validation/discrepancy summary.

Draft edits never change dashboard results. Publishing creates an immutable version and audit event. Alerts/reports must either pin a specific metric version or clearly follow the latest published version by an explicit setting.

## Validation and safety requirements

- Resolve field IDs against the tenant's selected source and schema revision; never accept arbitrary field paths from the client in generated SQL.
- Validate field types, condition operators, value types, enum sizes, nesting depth, date ranges, and query cost before preview or publish.
- Reject unresolved required mappings and ambiguous refund/status logic.
- Prevent refund double counting when data uses both negative amounts and separate refund rows.
- Do not sum different currencies without explicit conversion policy and rate provenance.
- Show matched, excluded, invalid, and unknown-status counts so customers can see what rules did.
- Mark definitions `needs_review` after an incompatible schema change; stop presenting affected figures as current/complete until reviewed.
- Every result carries metric version, rule version, source schema revision, currency, period, timezone, and freshness watermark.
- Tenant and role checks apply to draft, preview, reconciliation, publish, history, and query endpoints.

## Acceptance criteria

- An authorized customer can customize a template through UI/API fields and supported conditions without writing SQL or code.
- Preview results explain classification counts and show safe validation errors.
- Customer can reconcile a preview against a trusted total, then publish a version.
- Published metrics remain reproducible after later edits or template updates.
- Schema drift flags affected rules and never silently changes business meaning.
- Cross-tenant users cannot inspect or query another tenant's mappings, previews, or results.
