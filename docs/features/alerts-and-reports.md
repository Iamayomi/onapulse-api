# Threshold alerts and reports

**Status:** MVP follow-on after metrics are trustworthy

## Goal

Notify authorized users when a configured metric crosses a customer-defined threshold and deliver repeatable summaries without requiring users to watch the dashboard.

## User flow

1. An authorized user selects a metric, comparison window, condition, threshold, evaluation cadence, and recipients.
2. The platform validates that the metric is active and available for the selected source/time range.
3. A scheduled job evaluates the rule using the trusted analytics layer.
4. If the condition transitions into a triggered state, the platform creates an alert and sends the configured notification.
5. The user reviews alert history, status, and the supporting metric values; the rule can be edited, paused, or deleted.

## Functional requirements

- Support threshold conditions on approved metrics, including above/below and percentage-change rules where meaningful.
- Configure evaluation cadence, time window, timezone, notification recipients, and optional cooldown/deduplication behavior.
- Scope every rule, job, result, and recipient to its tenant and verify current permissions.
- Use Redis/BullMQ for operational scheduling and delivery jobs; CDC remains independent of this queue.
- Make job execution idempotent and track queued/running/succeeded/failed delivery state with retry history.
- Prevent repeated notifications for the same sustained condition according to a documented cooldown/recovery policy.
- Include the metric value, threshold, period, freshness, and a dashboard link in alert content.
- Keep an auditable history of rule creation, changes, pauses, and deletion.
- Reports use the same authorized metric definitions and show generation time and data freshness.

## Proposed control-plane schema

### `alert_rules`

| Column | Type | Requirements |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `organization_id` | UUID | Tenant FK |
| `metric_definition_id` | UUID | Tenant-owned metric FK |
| `name` | TEXT | Required |
| `condition` | JSONB | Validated operator/value/window; no executable expression |
| `evaluation_interval_seconds` | INT | Bounded by platform policy |
| `cooldown_seconds` | INT | Non-negative, bounded |
| `status` | TEXT | `active`, `paused`, `disabled` |
| `version` | INT | Incremented on edits |
| `created_by`, `updated_by` | UUID | User references |
| `created_at`, `updated_at` | TIMESTAMPTZ | Required |

### `alert_recipients`

Store `alert_rule_id`, `organization_id`, recipient type/reference, notification channel, status, and creation time. Recipient must be an active organization member or an explicitly verified destination.

### `alert_events`

Store `id`, tenant/rule/version/metric IDs, deduplication key, state (`triggered`, `recovered`, `delivery_failed`), observed value, threshold, period, freshness watermark, `created_at`, and safe delivery status. Uniqueness on `(organization_id, alert_rule_id, deduplication_key)` prevents duplicate triggers.

## Job contract and API requirements

Alert jobs include tenant, rule ID/version, evaluation window, and scheduled time. Workers reload and validate the active rule and metric before execution. Rule CRUD endpoints must be tenant-scoped and return validation errors for inactive metrics, unsupported conditions, out-of-range cadence, or unauthorized recipients. Do not trust job payload tenant IDs without checking ownership in PostgreSQL.

## Failure and safety behavior

- Do not trigger an alert from stale or incomplete data unless the customer explicitly configures that behavior; surface data-quality state.
- Invalid recipients, provider failure, or exhausted retries are visible and recoverable.
- Rule changes during an in-flight job must have deterministic behavior and use a rule version.
- Notification content must not include raw records or sensitive fields by default.

## Capabilities

- Configure threshold rules for approved metrics.
- Run alert evaluation and scheduled report generation as operational background jobs.
- Notify authorized recipients and retain delivery/status history.

## Acceptance criteria

- Rules are scoped to tenant and permitted metrics, and duplicate notifications are controlled.
- Job retries are safe and status is observable.
- Initial delivery channels and report cadence are configurable without coupling them to CDC transport.

## Initial scope and exclusions

- Start with one selected notification channel and basic scheduled summaries once customer requirements are known.
- Mobile push, SMS, complex escalation policies, and external webhook destinations can be added later.
