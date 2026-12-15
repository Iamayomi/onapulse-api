# Product and architecture design

## Product vision

Build a multi-tenant SaaS platform that connects to a company's operational data, keeps an analytical copy up to date, and presents trustworthy financial and operational intelligence through dashboards, alerts, reports, and APIs. The long-term product supports multiple industries through shared platform capabilities and industry-specific metric template packs, rather than separate codebases or hardcoded assumptions per industry.

The product is an analytical layer beside a customer's production systems. It should not make expensive analytical queries against those systems or allow an AI model to invent or freely execute financial calculations.

## Initial customer and use case

- **Initial market:** fintechs and payment companies, with growing businesses as a possible adjacent market.
- **MVP customer sources:** PostgreSQL and MongoDB. The MongoDB adapter uses NestJS's `@nestjs/mongoose` integration.
- **API database:** PostgreSQL is the SaaS control-plane database; it is separate from customer source databases.
- **Initial use case:** financial and transaction intelligence: transaction volume and value, revenue under customer-approved rules, failed payments, refunds, settlements, outstanding balances, and notable changes.
- **Customization:** platform metric templates plus customer-defined, versioned no-code field mappings and business rules. Never assume source field names, status values, currencies, or amount scales.
- **Long-term market:** all industries, including fintech, banking, logistics, retail, and others. The first pilot should validate one customer workflow; other industries are added through reusable template packs and mappings.

## MVP outcomes

1. An organization can create a workspace and manage its members.
2. An authorized user can register and validate a PostgreSQL or MongoDB customer data source securely.
3. The platform can discover the source schema and let the customer select data for analysis.
4. Selected data can be copied through an initial snapshot and kept current through PostgreSQL logical replication or MongoDB Change Streams.
5. Data is isolated by tenant and stored for analytical queries without burdening the customer's production database.
6. Customers can define or confirm financial metric semantics and view accurate dashboard results with historical comparisons.
7. Customers can configure threshold alerts and receive explanations grounded in calculated metrics.
8. Customers can preview, reconcile, publish, and revise their own metric rules without writing code.
9. Customers can see data-quality issues and distinguish fresh, delayed, partial, invalid, or review-required results.
10. Customers can audit who connected sources, changed rules, published definitions, and accessed sensitive data.

## Architecture decision

Use a **modular monolith** for the SaaS control plane, with separately runnable workers where workload or deployment needs justify them. A separate process or executable does not by itself make the design microservices.

## Industry customization model

Keep the platform's core model industry-neutral: organizations, sources,
schema mappings, typed rules, metric definitions, freshness, reconciliation,
permissions, and audit. Add industry packs as versioned catalogs of starter
metrics, terminology, validation rules, and dashboard layouts. A pack is a
starting point that customers map to their own source fields and policies; it
does not impose universal meanings for values such as `SUCCESS`, `REVENUE`, or
`COMPLETED`.

The MVP should validate one real workflow with a pilot customer while keeping
the template model reusable. Avoid claiming that every industry's metric pack
is available until it has been designed and tested with customers from that
industry.

## System context

```mermaid
flowchart LR
  User[Customer users] --> Web[Next.js web app]
  Web -->|HTTPS REST| API[NestJS control plane and analytics API]
  Web <-->|WebSocket notifications| API
  API --> PG[(PostgreSQL control-plane database)]
  API --> CH[(ClickHouse analytics store)]
  API --> Redis[(Redis + BullMQ operational jobs)]
  Redis --> Worker[TypeScript worker processes]
  Worker --> PG
  Worker --> CH
  CustomerPG[(Customer PostgreSQL)] <-->|Outbound TLS| Agent[NestJS TypeScript connector]
  CustomerMongo[(Customer MongoDB)] <-->|Outbound TLS via Mongoose| Agent
  Agent -->|Authenticated batches and heartbeats| Ingest[Ingestion endpoints]
  Ingest --> CH
  Ingest --> PG
  CH --> API
  API --> LLM[LLM provider, optional controlled tools]
```

The NestJS/TypeScript connector runs as a separately runnable process or container in the customer's environment and initiates outbound TLS connections. It supports customer PostgreSQL and MongoDB sources through source-specific adapters; the MongoDB adapter uses NestJS `@nestjs/mongoose`/Mongoose to manage its connection and access collections/change streams. The MVP should avoid requiring the customer to expose a production database to public inbound traffic. Ingestion endpoints validate connector identity and source ownership before accepting records.

## Logical components and ownership

| Component | Deployment boundary | Owns | Must not own |
| --- | --- | --- | --- |
| Next.js web app | Web deployment | User experience and client state | Authorization decisions or direct database access |
| NestJS API | One modular application | Authentication integration, tenancy, organization/source/metric/alert workflows, REST/WebSocket APIs | CDC capture or unbounded analytical scans |
| NestJS/TypeScript connector | Customer-side executable/container | PostgreSQL and MongoDB source adapters, metadata discovery, snapshot/CDC capture, local bounded buffering, checkpoints, heartbeat | Customer-facing user auth, billing, metric semantics |
| Ingestion handlers | Initially NestJS module or separately runnable TS process | Connector authentication, contract validation, tenant/source routing, acknowledgements | Trusting tenant IDs from payload without connector binding |
| TypeScript workers | Same repository, separate process as needed | Connection tests, alert/report jobs, provisioning and other operational tasks | Serving as CDC transport or bypassing tenant authorization |
| PostgreSQL | Managed/deployed control-plane database | Users, organizations, permissions, source configuration, metric definitions, job/audit metadata | High-volume analytical scans |
| ClickHouse | Analytical database | Replicated data, analytical projections, metric query execution | Control-plane source of truth or sole authorization enforcement |
| Redis + BullMQ | Operational infrastructure | Retryable operational jobs and schedules | Durable CDC event history |

Keep domain modules in NestJS aligned to business capabilities: `auth`, `organizations`, `members`, `data-sources`, `connectors`, `schemas`, `synchronization`, `industry-packs`, `metric-templates`, `metrics`, `rules`, `analytics`, `dashboards`, `data-quality`, `alerts`, `reports`, `insights`, `billing` (later), and `audit`. Modules communicate through application services and explicit contracts; avoid importing another module's persistence internals.

## Deployment topology (initial)

```mermaid
flowchart TB
  subgraph Customer[Customer private network]
    SourcePG[(PostgreSQL source)]
    SourceMongo[(MongoDB source)]
    Connector[NestJS TypeScript connector]
    SourcePG <--> Connector
    SourceMongo <--> Connector
  end
  subgraph SaaS[Initial SaaS environment]
    Edge[Cloudflare DNS/WAF]
    Web[Next.js]
    API[NestJS API]
    Jobs[TypeScript worker]
    Redis[(Redis)]
    Control[(PostgreSQL control plane)]
    Analytics[(ClickHouse)]
    Edge --> Web
    Edge --> API
    API --> Control
    API --> Analytics
    API --> Redis
    Redis --> Jobs
    Jobs --> Control
    Jobs --> Analytics
  end
  Connector -->|Outbound TLS| API
```

Use Docker/Compose for local development and an initial Linux/container deployment. Keep API and worker as separately runnable processes from the same codebase so resource-heavy jobs can be isolated without splitting the business domain into premature microservices. Store secrets in an appropriate secret manager in production; local environment files are for development only. Add managed or dedicated data-plane deployments when validated isolation, scale, residency, or customer requirements justify them.

## Runtime flows

### 1. Workspace and source setup

1. The user authenticates through the web app; the API establishes user identity and organization membership.
2. The API authorizes source management and stores source metadata in PostgreSQL. Credentials are stored encrypted or by secret reference.
3. The customer deploys/pairs the NestJS/TypeScript connector. Connector credentials are scoped to one source and can be rotated or revoked.
4. The connector tests connectivity, publishes schema metadata, and receives the approved selection revision.

### 2. Snapshot and CDC ingestion

1. The connector validates source-specific prerequisites and establishes a consistent snapshot/replication boundary: PostgreSQL logical replication position or MongoDB Change Stream resume position.
2. It streams selected snapshot rows in bounded batches, then changes from the corresponding WAL position.
3. Each batch has a versioned envelope, source identity, event IDs, ordering metadata, and selected fields only.
4. The ingestion path authenticates the connector, checks the source/tenant binding against PostgreSQL control metadata, validates the contract, and writes accepted data to ClickHouse.
5. Acknowledgements/checkpoint advancement follow the documented durability contract. Retries and duplicate delivery are safe.
6. Sync state and lag are persisted and exposed through the API; alerts are raised for stalled capture or WAL risk.

### 3. Dashboard query

1. The API authenticates the user and resolves active organization membership and metric permissions.
2. It loads the active, versioned metric definition from PostgreSQL.
3. It validates requested dates, timezone, filters, and bucket size against policy.
4. It generates parameterized analytical queries with tenant/source predicates and query limits.
5. ClickHouse returns aggregates; the API returns values with definition version, currency, freshness, and completeness state.
6. WebSocket messages notify clients that data changed; clients refetch through the same authorized API path.

### 4. Alert job

1. BullMQ schedules an evaluation using tenant ID, rule ID/version, and time window.
2. A worker reloads the rule and metric from PostgreSQL and rechecks tenant ownership/current status.
3. The worker queries the analytics API/query service, applies idempotency and cooldown rules, records the alert event, and enqueues delivery.
4. Delivery outcome and retries are recorded; notification failure does not affect CDC progress.

### 5. Natural-language explanation (later MVP phase)

The NestJS API supplies the LLM only with approved metric tools and authorized aggregate results. The model does not receive database credentials, unrestricted SQL access, or raw unselected customer records. Every answer should link to metric evidence, period, definition version, and freshness.

## Trust boundaries and security controls

| Boundary | Controls |
| --- | --- |
| Browser to SaaS edge/API | TLS, WAF/rate controls, secure sessions/tokens, CSRF policy where relevant |
| Customer network to SaaS | Outbound TLS, connector identity, short-lived/rotatable credentials, bounded payloads |
| API to PostgreSQL/ClickHouse/Redis | Private networking, service credentials with minimum privileges, TLS where supported, secret rotation |
| Tenant to tenant | Server-derived tenant context, tenant-scoped repositories, ingestion binding, analytical predicates, cross-tenant access checks |
| SaaS to LLM provider (later) | Approved aggregate-only context, tool allow-list, PII controls, provider retention review, spend/rate limits |
| Operator access | Least privilege, audited access, break-glass procedure, no routine raw-data access |

Encryption at rest and in transit, read-only source access, column selection/masking, retention/deletion, auditability, backup and recovery are launch requirements. A shared ClickHouse cluster still requires application-level tenant authorization on every query; physical partitioning is not an authorization control.

## Failure domains and recovery

- **Web/API unavailable:** connector may buffer within configured local bounds; user-facing queries resume when API is restored.
- **Control PostgreSQL unavailable:** reject configuration changes and ingestion acknowledgements that require control validation; do not accept unbound tenant/source traffic.
- **ClickHouse unavailable:** ingestion applies bounded backpressure; connector does not advance beyond safely acknowledged data and reports degraded status.
- **Redis unavailable:** operational jobs pause/retry after recovery; CDC progress must not depend on BullMQ.
- **Connector/customer source unavailable:** show stale/degraded state; resume from checkpoint when possible.
- **Lost PostgreSQL WAL position/slot or expired MongoDB resume history:** mark recovery required and perform a controlled resnapshot or documented repair; never label data current.
- **Schema incompatibility:** quarantine/pause affected stream and require an explicit mapping or compatible schema revision.

Define and test RPO/RTO for PostgreSQL control data and ClickHouse analytics separately. A backup is not considered valid until a restore procedure has been exercised.

## Scaling and evolution path

1. Start with a modular NestJS deployment and a separate worker process from the same repository; use source adapters for PostgreSQL and MongoDB.
2. Scale API replicas horizontally after session/state is externalized and migrations are safe.
3. Scale ingestion and worker processes independently by workload; apply per-tenant quotas and backpressure.
4. Tune ClickHouse schema, projections, and tenant workload isolation from measured query patterns.
5. Introduce Redpanda/Kafka only when durable event buffering/replay or throughput exceeds the direct ingestion design.
6. Split a service only when independent ownership, scaling, deployment cadence, or failure isolation has a demonstrated benefit.
7. Add Python only for a concrete statistical workload that SQL/TypeScript cannot serve well; it is excluded from the current stack.
8. Add Kubernetes or dedicated customer data planes when operational scale or enterprise requirements justify the cost.

## Architecture decisions to confirm before production

- Authentication provider/session approach and identity lifecycle.
- Connector enrollment, outbound protocol, certificate/credential rotation, and update mechanism.
- Exact PostgreSQL snapshot/logical replication method and MongoDB snapshot/Change Stream method, including supported versions and permission matrices.
- Ingestion acknowledgement semantics and ClickHouse durability/replication configuration.
- ClickHouse raw-history/current-state table strategy, partitioning, ordering, TTL, and deletion behavior.
- Shared versus isolated tenant storage model and any regulated-customer deployment options.
- Secret manager, KMS/key rotation, network topology, backup RPO/RTO, and data residency.
- Measured freshness and recovery objectives; no seconds-level SLA until benchmarked.

| Component | MVP technology | Responsibility |
| --- | --- | --- |
| Web app | Next.js + TypeScript | Workspace, connection setup, dashboard, analytics, alerts |
| SaaS API | NestJS + TypeScript | Authentication, tenancy, configuration, permissions, metrics and APIs |
| Customer connector | NestJS + TypeScript; PostgreSQL adapter and MongoDB adapter using `@nestjs/mongoose` | Secure outbound connection, source-specific snapshot/CDC, checkpoints and local buffering |
| Control-plane store | PostgreSQL | Organizations, users, permissions, connection metadata and configuration |
| Analytics store | ClickHouse | Replicated records and analytical query workloads |
| Operational jobs | Redis + BullMQ | Connection tests, scheduled work, report jobs and provisioning tasks |
| Packaging | Docker | Local development and initial deployment |

Use REST and WebSockets where needed. Keep the NestJS application modular; workers may share contracts and domain logic. Use a typed, allow-listed customer rule evaluator with ClickHouse SQL for calculations. An LLM may explain approved, permission-checked results through controlled tools.

## Explicitly deferred

- Python statistical engine and advanced forecasting/modeling.
- Redpanda/Kafka and a separate streaming platform until throughput, replay, or buffering needs require it.
- Kubernetes, NATS, microservices, and premature decomposition of auth, billing, or organization management.
- Customer database sources beyond PostgreSQL and MongoDB, unless a validated customer need changes the sequence.
- Unrestricted natural-language-to-SQL against customer databases.
- Arbitrary customer SQL, JavaScript, or executable plugins in the MVP. Consider plugins later only for needs that cannot be expressed safely with validated rules, and run them in an isolated sandbox.

## Production principles

- Enforce tenant context on every request, job, event, record, metric and query.
- Use read-only, least-privilege source credentials and encrypted transport; protect stored secrets with a managed key or envelope encryption approach.
- Provide audit logs, role-based permissions, credential rotation, retention/deletion controls and customer data export/removal paths.
- Minimize or mask sensitive columns and apply column-level access rules where appropriate.
- Make ingestion idempotent and checkpointed; handle retries, duplicates, schema changes and replay deliberately.
- Monitor replication lag and PostgreSQL WAL/replication-slot retention so a stalled connector cannot silently endanger the customer database.
- Apply query limits and workload controls to protect shared analytics infrastructure.
- Treat revenue, cash inflow, profit, refunds and settlements as distinct concepts. Require customer-approved definitions, explicit currencies, and decimal-safe calculations.
- Assess applicable privacy and financial-sector requirements before handling production data, especially for Nigerian customers.

## Delivery principle

Build reliable PostgreSQL-to-ClickHouse and MongoDB-to-ClickHouse paths and one useful financial intelligence use case first. Keep source-specific capture behind shared connector contracts; add technologies and supported sources only in response to demonstrated product or workload needs.
