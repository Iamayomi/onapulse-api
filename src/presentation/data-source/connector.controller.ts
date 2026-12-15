import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, Post } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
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
  @ApiOperation({ summary: "Connector heartbeat (agent-authenticated)" })
  async heartbeatEndpoint(@Param("connectorId") connectorId: string, @Body() dto: ConnectorHeartbeatDto) {
    return this.heartbeat.execute({ connectorId, connectorCredential: dto.connectorCredential, agentVersion: dto.agentVersion, capabilities: dto.capabilities, lastErrorCode: dto.lastErrorCode ?? null });
  }

  @Get(":connectorId/work")
  @ApiOperation({ summary: "Get assigned source work/config for connector (agent-authenticated). Credential passed as header x-connector-credential." })
  async getWork(@Param("connectorId") connectorId: string, @Body() dto: ConnectorAuthDto) {
    // Note: for GET some clients omit body; prefer POST /work. Kept for compatibility.
    return this.work.execute({ connectorId, connectorCredential: dto.connectorCredential });
  }

  @Post(":connectorId/work")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Get assigned source work/config for connector (agent-authenticated)" })
  async postWork(@Param("connectorId") connectorId: string, @Body() dto: ConnectorAuthDto, @Headers("x-connector-credential") headerCred?: string) {
    return this.work.execute({ connectorId, connectorCredential: dto.connectorCredential || headerCred || "" });
  }

  @Post(":connectorId/events")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Ingest a batch of CDC/snapshot events (agent-authenticated, idempotent)" })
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
  @ApiOperation({ summary: "Report discovered schema metadata (agent-authenticated, metadata only)" })
  async discovery(@Param("connectorId") connectorId: string, @Body() dto: ConnectorDiscoveryDto) {
    return this.reportDiscovery.execute({ connectorId, connectorCredential: dto.connectorCredential, discoveredSchema: dto.discoveredSchema ?? [] });
  }
}
