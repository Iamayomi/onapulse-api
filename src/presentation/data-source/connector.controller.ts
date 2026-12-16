import { Body, Controller, Headers, HttpCode, HttpStatus, Param, Post } from "@nestjs/common";
import { ApiBadRequestResponse, ApiBody, ApiHeader, ApiInternalServerErrorResponse, ApiOkResponse, ApiOperation, ApiParam, ApiTags, ApiUnauthorizedResponse } from "@nestjs/swagger";
import { Public } from "@/common/decorators/auth.decorator";
import { ConnectorHeartbeatUseCase } from "@/domain/data-source/use-cases/connector-heartbeat.usecase";
import { GetConnectorWorkUseCase } from "@/domain/data-source/use-cases/get-connector-work.usecase";
import { IngestConnectorBatchUseCase } from "@/domain/data-source/use-cases/ingest-connector-batch.usecase";
import { ReportConnectorDiscoveryUseCase } from "@/domain/data-source/use-cases/report-connector-discovery.usecase";
import { ConnectorAuthDto, ConnectorHeartbeatDto, ConnectorIngestDto, ConnectorDiscoveryDto } from "./dto/connector.dto";

/**
 * Connector-agent API (machine-to-machine).
 *
 * Auth: connectorId (path) + one-time-issued connector credential (body) verified
 * against stored hash. The credential is never stored in cleartext and never logged.
 * Public() bypasses user JWT auth; connector auth is enforced in use cases.
 */
@ApiTags("Connector Agent")
@Public()
@Controller("connectors")
export class ConnectorController {
  constructor(
    private readonly heartbeat: ConnectorHeartbeatUseCase,
    private readonly work: GetConnectorWorkUseCase,
    private readonly ingest: IngestConnectorBatchUseCase,
    private readonly reportDiscovery: ReportConnectorDiscoveryUseCase,
  ) {}

  @Post(":connectorId/heartbeat")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Connector heartbeat (agent-authenticated)",
    description: `
**Connector Heartbeat (Machine-to-Machine)**

Receives a heartbeat from an outbound connector agent to report liveness and runtime metadata.

**Authentication:**
- This endpoint is \`@Public()\` for user JWT auth, but **connector-authenticated** at the use-case layer
- Agent must send a valid \`connectorId\` (path) and \`connectorCredential\` (body)
- Connector credential is verified against a stored hash; it is never stored in cleartext and must never be logged

**Process:**
1. Validates payload shape
2. Verifies connector identity + credential
3. Updates connector liveness/heartbeat metadata (version/capabilities/last error code)
4. Returns an acknowledgement/result payload for the agent

**Typical Agent Usage:**
- Call periodically (on interval) while the agent process is healthy
- Include \`agentVersion\` / \`capabilities\` to aid control-plane diagnostics
- Send \`lastErrorCode\` when reporting a degraded/retry state

**Security Notes:**
- Do not expose connector credentials in logs or metrics labels
- Treat this endpoint as machine-only

**Error Handling:**
- \`400\`: Validation error (invalid payload)
- \`401\`: Invalid connector credentials / unauthorized connector
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "connectorId", description: "Connector identifier", example: "conn_123" })
  @ApiBody({ type: ConnectorHeartbeatDto })
  @ApiOkResponse({ description: "Heartbeat accepted" })
  @ApiBadRequestResponse({ description: "Validation error (invalid payload)" })
  @ApiUnauthorizedResponse({ description: "Invalid connector credential" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async heartbeatEndpoint(@Param("connectorId") connectorId: string, @Body() dto: ConnectorHeartbeatDto) {
    return this.heartbeat.execute({ connectorId, connectorCredential: dto.connectorCredential, agentVersion: dto.agentVersion, capabilities: dto.capabilities, lastErrorCode: dto.lastErrorCode ?? null });
  }

  @Post(":connectorId/work")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Get assigned source work/config for connector (agent-authenticated)",
    description: `
**Fetch Connector Work Assignment (Machine-to-Machine)**

Returns the current work assignment/configuration for a connector agent (source config, selection, checkpoints, and sync instructions).

**Authentication:**
- \`@Public()\` for user JWT auth, but **connector-authenticated** in the use case
- Requires valid \`connectorId\` + connector credential
- Credential may be provided in body (\`connectorCredential\`) or \`x-connector-credential\` header (header fallback supported here)

**Process:**
1. Validates connector identity and credential
2. Loads connector assignment and related data source config
3. Resolves selection/sensitive-field rules and sync checkpoints
4. Returns a work payload instructing the agent what to do next (e.g. snapshot/cdc/paused)

**Agent Usage Notes:**
- Prefer this POST endpoint for reliable credential transport
- Poll on an interval; back off on errors
- Treat returned config as authoritative for the current cycle

**Security Notes:**
- Work payload should contain only metadata/config needed by the agent
- Secrets must not be logged; credential is verified by hash

**Error Handling:**
- \`400\`: Validation error (missing/invalid payload)
- \`401\`: Invalid connector credential
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "connectorId", description: "Connector identifier", example: "conn_123" })
  @ApiHeader({ name: "x-connector-credential", required: false, description: "Connector credential (alternative to body field)" })
  @ApiBody({ type: ConnectorAuthDto })
  @ApiOkResponse({ description: "Connector work assignment returned" })
  @ApiBadRequestResponse({ description: "Validation error (missing/invalid payload)" })
  @ApiUnauthorizedResponse({ description: "Invalid connector credential" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async postWork(@Param("connectorId") connectorId: string, @Body() dto: ConnectorAuthDto, @Headers("x-connector-credential") headerCred?: string) {
    return this.work.execute({ connectorId, connectorCredential: dto.connectorCredential || headerCred || "" });
  }

  @Post(":connectorId/events")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Ingest a batch of CDC/snapshot events (agent-authenticated, idempotent)",
    description: `
**Ingest Connector Event Batch (Machine-to-Machine)**

Accepts a batch of snapshot/CDC events from a connector agent and applies idempotent ingestion into the sync pipeline.

**Authentication:**
- \`@Public()\` for user JWT auth, but **connector-authenticated** in the use case
- Requires valid \`connectorId\` + \`connectorCredential\`

**Process:**
1. Validates connector identity and credential
2. Validates batch metadata (\`streamKey\`, \`kind\`, events payload)
3. Applies selection/sensitive-field rules (mask/exclude) before persistence downstream
4. Persists events/checkpoint progress idempotently (safe for retries)
5. Records dead-letter entries for rejected/invalid events where applicable
6. Returns ingestion result/counters

**Idempotency & Retry Behavior:**
- Agents may retry the same batch safely (duplicate deliveries should be deduped)
- Checkpoints advance according to successful ingestion rules
- Use stable event IDs from the agent for deterministic dedupe

**Security Notes:**
- Payload may contain source row data; handle as sensitive
- Never log raw event payloads or connector credentials
- Selection/sensitive-field enforcement is mandatory before sink emission

**Error Handling:**
- \`400\`: Validation error (invalid batch payload)
- \`401\`: Invalid connector credential
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "connectorId", description: "Connector identifier", example: "conn_123" })
  @ApiBody({ type: ConnectorIngestDto })
  @ApiOkResponse({ description: "Batch ingested (idempotent)" })
  @ApiBadRequestResponse({ description: "Validation error (invalid batch payload)" })
  @ApiUnauthorizedResponse({ description: "Invalid connector credential" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async ingestEvents(@Param("connectorId") connectorId: string, @Body() dto: ConnectorIngestDto) {
    return this.ingest.execute({
      connectorId,
      connectorCredential: dto.connectorCredential,
      streamKey: dto.streamKey,
      kind: dto.kind,
      checkpoint: dto.checkpoint,
      events: dto.events,
    });
  }

  @Post(":connectorId/discovery")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Report discovered schema metadata (agent-authenticated, metadata only)",
    description: `
**Report Connector Schema Discovery (Machine-to-Machine)**

Accepts schema discovery metadata reported by the connector agent (tables/columns/types), not row data.

**Authentication:**
- \`@Public()\` for user JWT auth, but **connector-authenticated** in the use case
- Requires valid \`connectorId\` + \`connectorCredential\`

**Process:**
1. Validates connector identity and credential
2. Validates discovery payload shape
3. Stores discovered schema metadata for the assigned data source
4. Updates discovery timestamps/hash metadata used for schema-drift detection
5. Returns acknowledgement

**Payload Expectations:**
- Metadata only (schemas/tables/columns/data types/nullability/etc.)
- No source row contents should be sent in this endpoint

**Security Notes:**
- Do not log connector credentials
- Treat schema metadata as tenant-scoped sensitive metadata

**Error Handling:**
- \`400\`: Validation error (invalid discovery payload)
- \`401\`: Invalid connector credential
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "connectorId", description: "Connector identifier", example: "conn_123" })
  @ApiBody({ type: ConnectorDiscoveryDto })
  @ApiOkResponse({ description: "Discovery metadata accepted" })
  @ApiBadRequestResponse({ description: "Validation error (invalid discovery payload)" })
  @ApiUnauthorizedResponse({ description: "Invalid connector credential" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async discovery(@Param("connectorId") connectorId: string, @Body() dto: ConnectorDiscoveryDto) {
    return this.reportDiscovery.execute({ connectorId, connectorCredential: dto.connectorCredential, discoveredSchema: dto.discoveredSchema ?? [] });
  }
}
