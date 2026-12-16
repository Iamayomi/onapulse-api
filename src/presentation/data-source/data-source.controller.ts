import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { MembershipRole } from "@/common";
import { HttpUserId } from "@/common/decorators/auth.decorator";
import { OrgRoles } from "@/common/decorators/organization.decorator";
import { RequestContextUtil } from "@/common/utils/request-context.utils";
import { BearerTokenGuard } from "@/infrastructure/auth/guards/bearer-token.guard";
import { OrganizationContextGuard } from "@/infrastructure/auth/guards/organization-context.guard";
import { RegisterDataSourceUseCase } from "@/domain/data-source/use-cases/register-data-source.usecase";
import { ListDataSourcesUseCase } from "@/domain/data-source/use-cases/list-data-sources.usecase";
import { GetDataSourceUseCase } from "@/domain/data-source/use-cases/get-data-source.usecase";
import { GetDataSourceStatusUseCase } from "@/domain/data-source/use-cases/get-data-source-status.usecase";
import { TestDataSourceConnectionUseCase } from "@/domain/data-source/use-cases/test-data-source-connection.usecase";
import { PauseDataSourceUseCase } from "@/domain/data-source/use-cases/pause-data-source.usecase";
import { ResumeDataSourceUseCase } from "@/domain/data-source/use-cases/resume-data-source.usecase";
import { DeleteDataSourceUseCase } from "@/domain/data-source/use-cases/delete-data-source.usecase";
import { RegisterConnectorUseCase } from "@/domain/data-source/use-cases/register-connector.usecase";
import { RotateDataSourceCredentialUseCase } from "@/domain/data-source/use-cases/rotate-data-source-credential.usecase";
import { DiscoverDataSourceSchemaUseCase } from "@/domain/data-source/use-cases/discover-data-source-schema.usecase";
import { UpdateDataSourceSelectionUseCase } from "@/domain/data-source/use-cases/update-data-source-selection.usecase";
import { GetDataSourceSelectionUseCase } from "@/domain/data-source/use-cases/get-data-source-selection.usecase";
import { ListSyncDeadLettersUseCase } from "@/domain/data-source/use-cases/list-sync-dead-letters.usecase";
import { ResolveSyncDeadLetterUseCase } from "@/domain/data-source/use-cases/resolve-sync-dead-letter.usecase";
import { ResetDataSourceSyncUseCase } from "@/domain/data-source/use-cases/reset-data-source-sync.usecase";
import { ReplaySyncDeadLettersUseCase } from "@/domain/data-source/use-cases/replay-sync-dead-letters.usecase";
import { BackfillClickHouseUseCase } from "@/domain/data-source/use-cases/backfill-clickhouse.usecase";
import { DataSourceParamDto, OrgParamDto, RegisterDataSourceDto, RotateDataSourceCredentialDto, UpdateDataSourceSelectionDto } from "./dto/data-source.dto";

type ReqWithId = { headers: Record<string, string | string[] | undefined> };

@ApiTags("Data Sources")
@ApiBearerAuth()
@UseGuards(BearerTokenGuard, OrganizationContextGuard)
@Controller("organizations/:organizationId/data-sources")
export class DataSourceController {
  constructor(
    private readonly registerSource: RegisterDataSourceUseCase,
    private readonly listSources: ListDataSourcesUseCase,
    private readonly getSource: GetDataSourceUseCase,
    private readonly getSourceStatus: GetDataSourceStatusUseCase,
    private readonly testSource: TestDataSourceConnectionUseCase,
    private readonly pauseSource: PauseDataSourceUseCase,
    private readonly resumeSource: ResumeDataSourceUseCase,
    private readonly deleteSource: DeleteDataSourceUseCase,
    private readonly registerConnector: RegisterConnectorUseCase,
    private readonly rotateCredential: RotateDataSourceCredentialUseCase,
    private readonly discoverSchema: DiscoverDataSourceSchemaUseCase,
    private readonly updateSelection: UpdateDataSourceSelectionUseCase,
    private readonly getSelection: GetDataSourceSelectionUseCase,
    private readonly listDeadLetters: ListSyncDeadLettersUseCase,
    private readonly resolveDeadLetter: ResolveSyncDeadLetterUseCase,
    private readonly resetSync: ResetDataSourceSyncUseCase,
    private readonly replayDeadLetters: ReplaySyncDeadLettersUseCase,
    private readonly backfillClickHouse: BackfillClickHouseUseCase,
  ) {}

  @Post()
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @ApiOperation({ summary: "Register a customer PostgreSQL data source (owner/admin)" })
  async register(
    @HttpUserId() userId: string,
    @Param() params: OrgParamDto,
    @Body() dto: RegisterDataSourceDto,
    @Req() req: ReqWithId,
  ) {
    return this.registerSource.execute({
      organizationId: params.organizationId,
      actorUserId: userId,
      name: dto.name,
      engine: dto.engine,
      host: dto.host,
      port: dto.port,
      database_name: dto.database_name,
      tls_mode: dto.tls_mode,
      credential: dto.credential,
      source_config: dto.source_config,
      requestId: RequestContextUtil.getRequestId(req as any),
    });
  }

  @Get()
  @ApiOperation({ summary: "List data sources (active org member)" })
  async list(@Param() params: OrgParamDto) {
    return this.listSources.execute(params.organizationId);
  }

  @Get(":dataSourceId")
  @ApiOperation({ summary: "Get a data source (active org member)" })
  async getOne(@Param() params: DataSourceParamDto) {
    return this.getSource.execute(params.organizationId, params.dataSourceId);
  }

  @Get(":dataSourceId/status")
  @ApiOperation({ summary: "Get data source health/status + connector state (active org member)" })
  async getStatus(@Param() params: DataSourceParamDto) {
    return this.getSourceStatus.execute(params.organizationId, params.dataSourceId);
  }

  @Post(":dataSourceId/discover")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Discover source schema (PostgreSQL/MySQL/MSSQL; owner/admin). Metadata only, no row data." })
  async discover(@HttpUserId() userId: string, @Param() params: DataSourceParamDto, @Req() req: ReqWithId) {
    return this.discoverSchema.execute({ organizationId: params.organizationId, dataSourceId: params.dataSourceId, actorUserId: userId, requestId: RequestContextUtil.getRequestId(req as any) });
  }

  @Get(":dataSourceId/selection")
  @ApiOperation({ summary: "Get discovered schema + selection/sensitive-field rules (active org member)" })
  async selection(@Param() params: DataSourceParamDto) {
    return this.getSelection.execute(params.organizationId, params.dataSourceId);
  }

  @Post(":dataSourceId/selection")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Set selected tables/columns and sensitive-field rules (owner/admin)" })
  async setSelection(
    @HttpUserId() userId: string,
    @Param() params: DataSourceParamDto,
    @Body() dto: UpdateDataSourceSelectionDto,
    @Req() req: ReqWithId,
  ) {
    return this.updateSelection.execute({
      organizationId: params.organizationId,
      dataSourceId: params.dataSourceId,
      actorUserId: userId,
      selectedTables: dto.selectedTables ?? [],
      sensitiveFields: dto.sensitiveFields ?? [],
      requestId: RequestContextUtil.getRequestId(req as any),
    });
  }

  @Post(":dataSourceId/test")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Test a data source connection (owner/admin)" })
  async test(
    @HttpUserId() userId: string,
    @Param() params: DataSourceParamDto,
    @Req() req: ReqWithId,
  ) {
    return this.testSource.execute({
      organizationId: params.organizationId,
      dataSourceId: params.dataSourceId,
      actorUserId: userId,
      requestId: RequestContextUtil.getRequestId(req as any),
    });
  }

  @Post(":dataSourceId/pause")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Pause a data source (owner/admin)" })
  async pause(@HttpUserId() userId: string, @Param() params: DataSourceParamDto, @Req() req: ReqWithId) {
    return this.pauseSource.execute({ organizationId: params.organizationId, dataSourceId: params.dataSourceId, actorUserId: userId, requestId: RequestContextUtil.getRequestId(req as any) });
  }

  @Post(":dataSourceId/resume")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Resume a data source (owner/admin)" })
  async resume(@HttpUserId() userId: string, @Param() params: DataSourceParamDto, @Req() req: ReqWithId) {
    return this.resumeSource.execute({ organizationId: params.organizationId, dataSourceId: params.dataSourceId, actorUserId: userId, requestId: RequestContextUtil.getRequestId(req as any) });
  }

  @Delete(":dataSourceId")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Delete a data source (owner/admin)" })
  async remove(@HttpUserId() userId: string, @Param() params: DataSourceParamDto, @Req() req: ReqWithId) {
    return this.deleteSource.execute({ organizationId: params.organizationId, dataSourceId: params.dataSourceId, actorUserId: userId, requestId: RequestContextUtil.getRequestId(req as any) });
  }

  @Post(":dataSourceId/connectors")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @ApiOperation({ summary: "Register a connector identity for a data source (owner/admin). Credential is shown once." })
  async createConnector(@HttpUserId() userId: string, @Param() params: DataSourceParamDto, @Req() req: ReqWithId) {
    return this.registerConnector.execute({ organizationId: params.organizationId, dataSourceId: params.dataSourceId, actorUserId: userId, requestId: RequestContextUtil.getRequestId(req as any) });
  }

  @Post(":dataSourceId/rotate-credential")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Rotate a data source credential (owner/admin). Secret is never returned." })
  async rotate(
    @HttpUserId() userId: string,
    @Param() params: DataSourceParamDto,
    @Body() dto: RotateDataSourceCredentialDto,
    @Req() req: ReqWithId,
  ) {
    return this.rotateCredential.execute({
      organizationId: params.organizationId,
      dataSourceId: params.dataSourceId,
      actorUserId: userId,
      credential: dto.credential,
      requestId: RequestContextUtil.getRequestId(req as any),
    });
  }

  @Get(":dataSourceId/dead-letters")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @ApiOperation({ summary: "List sync dead-letter/rejected events (metadata only)" })
  async deadLetters(@Param() params: DataSourceParamDto) {
    return this.listDeadLetters.execute(params.organizationId, params.dataSourceId);
  }

  @Post(":dataSourceId/dead-letters/:deadLetterId/resolve")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Mark a dead-letter as resolved (operator action)" })
  async resolveDead(@HttpUserId() actorUserId: string, @Param() params: any, @Req() req: ReqWithId) {
    return this.resolveDeadLetter.execute({ organizationId: params.organizationId, dataSourceId: params.dataSourceId, deadLetterId: params.deadLetterId, actorUserId, requestId: RequestContextUtil.getRequestId(req as any) });
  }

  @Post(":dataSourceId/dead-letters/replay")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Replay unresolved dead-letter events through ingest" })
  async replayDead(@HttpUserId() actorUserId: string, @Param() params: DataSourceParamDto, @Req() req: ReqWithId) {
    return this.replayDeadLetters.execute({ organizationId: params.organizationId, dataSourceId: params.dataSourceId, actorUserId, requestId: RequestContextUtil.getRequestId(req as any) });
  }

  @Post(":dataSourceId/sync/backfill-clickhouse")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Chunked Postgres->ClickHouse backfill (idempotent)" })
  async backfill(@HttpUserId() actorUserId: string, @Param() params: DataSourceParamDto, @Body() body: { resetCursor?: boolean; limit?: number } = {}, @Req() req: ReqWithId) {
    return this.backfillClickHouse.execute({ organizationId: params.organizationId, dataSourceId: params.dataSourceId, actorUserId, requestId: RequestContextUtil.getRequestId(req as any), resetCursor: !!body?.resetCursor, limit: body?.limit });
  }

  @Post(":dataSourceId/sync/reset")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Reset sync checkpoints to force a resnapshot on next connector cycle" })
  async reset(@HttpUserId() actorUserId: string, @Param() params: DataSourceParamDto, @Req() req: ReqWithId) {
    return this.resetSync.execute({ organizationId: params.organizationId, dataSourceId: params.dataSourceId, actorUserId, requestId: RequestContextUtil.getRequestId(req as any) });
  }
}
