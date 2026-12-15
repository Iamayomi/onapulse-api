# Organizations, users, and tenant isolation

**Status:** MVP foundation

## Goal

Give each customer a workspace whose users, configuration, jobs, and data are isolated from every other tenant. Tenant isolation is a system-wide property, not only a filter in the user interface.

## Primary users

- **Workspace owner:** creates the workspace, manages members, and controls its data connections.
- **Workspace administrator:** manages members, sources, metrics, and alerts within granted permissions.
- **Analyst/member:** views permitted dashboards and reports.
- **Platform operator:** supports the service through audited operational access; this does not grant routine customer data access.

## User flows

1. A user registers or signs in and creates an organization.
2. The creator becomes its owner and can invite members.
3. An owner or administrator assigns a role to each member.
4. Members switch between organizations they belong to; all subsequent API and data requests use the selected organization context.
5. An owner removes a member or changes their role. Future requests and jobs must reflect the change.

## Functional requirements

- Organizations have stable IDs, names, lifecycle status, and creation/update timestamps.
- Membership is explicit and unique per user/organization. Roles are defined and enforced server-side.
- All tenant-owned resources (sources, connector identities, metric definitions, alerts, reports, and query results) have an owning organization.
- The API derives or validates tenant context from authenticated membership. A client-supplied organization ID alone is never proof of access.
- Background jobs and events carry tenant and resource identity; workers revalidate ownership before processing.
- Audit events cover membership changes, role changes, source configuration, data access settings, and other security-sensitive operations.
- User-facing errors do not reveal whether another tenant's resource exists.

## Proposed control-plane schema

Types below are logical PostgreSQL types; implementation may adjust names and ID strategy consistently.

### `users`

| Column | Type | Requirements |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `email` | CITEXT | Required, unique, normalized |
| `display_name` | TEXT | Required |
| `status` | TEXT | `active`, `disabled`, `pending` |
| `created_at`, `updated_at` | TIMESTAMPTZ | Required, UTC |

### `organizations`

| Column | Type | Requirements |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `name` | TEXT | Required, non-empty |
| `slug` | CITEXT | Required, unique |
| `status` | TEXT | `active`, `suspended`, `deleted` |
| `created_at`, `updated_at` | TIMESTAMPTZ | Required |

### `organization_memberships`

| Column | Type | Requirements |
| --- | --- | --- |
| `organization_id` | UUID | FK to organizations, part of primary key |
| `user_id` | UUID | FK to users, part of primary key |
| `role` | TEXT | MVP roles: `owner`, `admin`, `analyst`, `viewer` |
| `status` | TEXT | `active`, `invited`, `revoked` |
| `created_at`, `updated_at` | TIMESTAMPTZ | Required |

Constraint: at most one active owner is not sufficient; each active organization must retain at least one owner. Enforce ownership transfer/removal in a transaction.

### `audit_events`

| Column | Type | Requirements |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `organization_id` | UUID | FK, required except platform-level events |
| `actor_user_id` | UUID | Nullable for system actors |
| `action` | TEXT | Stable action name |
| `resource_type`, `resource_id` | TEXT, UUID | Target reference |
| `metadata` | JSONB | Allow-listed metadata only; never secrets or raw records |
| `request_id` | TEXT | Correlation to request/job |
| `created_at` | TIMESTAMPTZ | Required, append-only |

Indexes: membership lookup by `(user_id, status)`, tenant resource lookup by `organization_id`, and audit history by `(organization_id, created_at DESC)`.

## Authorization requirements

| Action | Owner | Admin | Analyst | Viewer |
| --- | --- | --- | --- | --- |
| View dashboards and permitted metrics | Yes | Yes | Yes | Yes |
| Manage members and roles | Yes | Yes | No | No |
| Manage data sources and sync | Yes | Yes | No | No |
| Define/edit metrics and alerts | Yes | Yes | Configurable; MVP allow | No |
| View audit history | Yes | Yes | No | No |
| Transfer ownership/delete workspace | Yes | No | No | No |

Use deny-by-default authorization. The exact Analyst capabilities should be confirmed before launch.

## Security and failure cases

- Reject absent, expired, or revoked authentication.
- Reject requests for organizations where the caller has no active membership.
- Reject cross-tenant resource IDs consistently in API, worker, and analytics paths.
- Role changes and removals take effect on subsequent authorization checks; long-running tasks must check current authorization at safe boundaries.
- Audit records must not include passwords, connection strings, tokens, or raw sensitive data.

## Capabilities

- Create an organization/workspace and manage memberships.
- Authenticate users and enforce role-based permissions on API and data access.
- Attach an organization context to all owned resources and background work.
- Record security-sensitive actions in an audit trail.

## Acceptance criteria

- A user can access only organizations they belong to and only actions their role permits.
- API, worker, and analytical query paths reject missing or mismatched tenant context.
- Audit records identify the actor, action, target, and time for relevant changes.
- Automated checks cover cross-tenant attempts for representative API resources and jobs.

## Out of scope for the initial version

- Enterprise SSO/SCIM provisioning and custom role designer.
- Customer-managed encryption keys and dedicated single-tenant data planes.
