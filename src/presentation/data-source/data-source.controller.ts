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
import { ApiBadRequestResponse, ApiBearerAuth, ApiBody, ApiForbiddenResponse, ApiInternalServerErrorResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiParam, ApiTags, ApiUnauthorizedResponse } from "@nestjs/swagger";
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
import { EnqueueClickHouseBackfillUseCase } from "@/domain/data-source/use-cases/enqueue-clickhouse-backfill.usecase";
import { EnqueueSyncDeadLetterReplayUseCase } from "@/domain/data-source/use-cases/enqueue-sync-dead-letter-replay.usecase";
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
    private readonly enqueueClickHouseBackfill: EnqueueClickHouseBackfillUseCase,
    private readonly enqueueSyncDeadLetterReplay: EnqueueSyncDeadLetterReplayUseCase,
  ) {}

  @Post()
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @ApiOperation({
    summary: "Register a data source (owner/admin)",
    description: `
**Register Data Source**

Registers a tenant-owned source database connection (metadata + encrypted credential reference) for sync.

**Process:**
1. Authenticates caller and enforces org membership/role (owner/admin)
2. Validates source config and credential payload
3. Stores data source metadata (engine/host/port/db/tls/config)
4. Encrypts and stores source credential securely (secret is never returned)
5. Returns a safe data-source view

**Security:**
- Requires valid access token + active org membership
- Owner/admin role required
- Credentials are encrypted at rest; API responses never return secrets
- Tenant boundary is enforced by organization context

**Error Handling:**
- \`400\`: Validation error / invalid config
- \`401\`: Missing or invalid access token
- \`403\`: Insufficient organization role
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiBody({ type: RegisterDataSourceDto })
  @ApiOkResponse({ description: "Data source registered (safe view)" })
  @ApiBadRequestResponse({ description: "Validation/configuration error" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Insufficient organization role" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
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
  @ApiOperation({
    summary: "List data sources (active org member)",
    description: `
**List Data Sources**

Lists registered data sources for an organization.

**Security:**
- Requires valid access token
- Requires active organization membership

**Response Notes:**
- Returns safe source metadata only (no credentials/secrets)

**Error Handling:**
- \`401\`: Missing or invalid access token
- \`403\`: No active organization membership
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiOkResponse({ description: "Data source list returned" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "No active organization membership" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async list(@Param() params: OrgParamDto) {
    return this.listSources.execute(params.organizationId);
  }

  @Get(":dataSourceId")
  @ApiOperation({
    summary: "Get a data source (active org member)",
    description: `
**Get Data Source**

Returns a single data source's safe metadata.

**Security:**
- Requires valid access token
- Requires active organization membership
- Org/data-source tenancy is enforced

**Error Handling:**
- \`401\`: Missing or invalid access token
- \`403\`: No active organization membership
- \`404\`: Data source not found
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiParam({ name: "dataSourceId", description: "Data source ID" })
  @ApiOkResponse({ description: "Data source returned" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "No active organization membership" })
  @ApiNotFoundResponse({ description: "Data source not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async getOne(@Param() params: DataSourceParamDto) {
    return this.getSource.execute(params.organizationId, params.dataSourceId);
  }

  @Get(":dataSourceId/status")
  @ApiOperation({
    summary: "Get data source health/status + connector state (active org member)",
    description: `
**Get Data Source Status**

Returns current health/sync status for a data source, including connector state and safe error signals.

**Includes (typical):**
- Source connection/test state
- Connector registration/heartbeat freshness
- Sync/checkpoint lag/freshness indicators (when available)
- Safe error code/message metadata (no secrets)

**Security:**
- Requires valid access token
- Requires active organization membership

**Error Handling:**
- \`401\`: Missing or invalid access token
- \`403\`: No active organization membership
- \`404\`: Data source not found
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiParam({ name: "dataSourceId", description: "Data source ID" })
  @ApiOkResponse({ description: "Data source status returned" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "No active organization membership" })
  @ApiNotFoundResponse({ description: "Data source not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async getStatus(@Param() params: DataSourceParamDto) {
    return this.getSourceStatus.execute(params.organizationId, params.dataSourceId);
  }

  @Post(":dataSourceId/discover")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Discover source schema (owner/admin)",
    description: `
**Discover Source Schema (Metadata Only)**

Connects to the source (where supported) and discovers schema metadata (tables/columns/types) for selection.

**Process:**
1. Authenticates caller and enforces owner/admin role
2. Loads source config + decrypts credential in-memory for connection
3. Reads schema metadata only (no row data)
4. Stores discovered schema snapshot/hash/timestamp
5. Returns discovered schema metadata

**Security:**
- Requires valid access token + owner/admin role
- Reads metadata only; does not return or persist row contents
- Credentials are decrypted in-memory only and never logged

**Error Handling:**
- \`400\`: Invalid source config / unsupported engine for direct discovery
- \`401\`: Missing or invalid access token
- \`403\`: Insufficient organization role
- \`404\`: Data source not found
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiParam({ name: "dataSourceId", description: "Data source ID" })
  @ApiOkResponse({ description: "Schema discovery completed" })
  @ApiBadRequestResponse({ description: "Invalid config or unsupported discovery mode" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Insufficient organization role" })
  @ApiNotFoundResponse({ description: "Data source not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async discover(@HttpUserId() userId: string, @Param() params: DataSourceParamDto, @Req() req: ReqWithId) {
    return this.discoverSchema.execute({ organizationId: params.organizationId, dataSourceId: params.dataSourceId, actorUserId: userId, requestId: RequestContextUtil.getRequestId(req as any) });
  }

  @Get(":dataSourceId/selection")
  @ApiOperation({
    summary: "Get discovered schema + selection/sensitive-field rules (active org member)",
    description: `
**Get Source Selection**

Returns discovered schema metadata and the current sync selection (tables/columns) plus sensitive-field rules.

**Use Cases:**
- Render schema picker UI
- Review selected tables/columns
- Review mask/exclude rules for sensitive fields

**Security:**
- Requires valid access token
- Requires active organization membership
- Metadata only (no source row data)

**Error Handling:**
- \`401\`: Missing or invalid access token
- \`403\`: No active organization membership
- \`404\`: Data source not found
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiParam({ name: "dataSourceId", description: "Data source ID" })
  @ApiOkResponse({ description: "Selection returned" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "No active organization membership" })
  @ApiNotFoundResponse({ description: "Data source not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async selection(@Param() params: DataSourceParamDto) {
    return this.getSelection.execute(params.organizationId, params.dataSourceId);
  }

  @Post(":dataSourceId/selection")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Set selected tables/columns and sensitive-field rules (owner/admin)",
    description: `
**Update Source Selection**

Updates which tables/columns are ingested and which sensitive fields are masked or excluded.

**Process:**
1. Authenticates caller and enforces owner/admin role
2. Validates selection payload and sensitive-field rules
3. Stores selection + sensitive rules (versioned/hash-tracked as implemented)
4. Applies changes to future sync/ingest behavior

**Rule Semantics:**
- \`exclude\`: field is removed before persistence/sink
- \`mask\`: field is redacted/masked before persistence/sink

**Security:**
- Requires valid access token + owner/admin role
- Enforced at ingest boundary to prevent sensitive-data leakage

**Error Handling:**
- \`400\`: Validation error (invalid selection/rules)
- \`401\`: Missing or invalid access token
- \`403\`: Insufficient organization role
- \`404\`: Data source not found
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiParam({ name: "dataSourceId", description: "Data source ID" })
  @ApiBody({ type: UpdateDataSourceSelectionDto })
  @ApiOkResponse({ description: "Selection updated" })
  @ApiBadRequestResponse({ description: "Validation error" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Insufficient organization role" })
  @ApiNotFoundResponse({ description: "Data source not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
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
  @ApiOperation({
    summary: "Test a data source connection (owner/admin)",
    description: `
**Test Data Source Connection**

Validates that the configured source is reachable and credentials/TLS settings work.

**Process:**
1. Authenticates caller and enforces owner/admin role
2. Loads source + encrypted credential
3. Attempts a safe connectivity check
4. Stores test outcome/status metadata (safe error code/message)
5. Returns test result

**Security:**
- Requires valid access token + owner/admin role
- Credential is decrypted in-memory only
- No raw secrets or sensitive DB errors are returned

**Error Handling:**
- \`400\`: Invalid config
- \`401\`: Missing or invalid access token
- \`403\`: Insufficient organization role
- \`404\`: Data source not found
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiParam({ name: "dataSourceId", description: "Data source ID" })
  @ApiOkResponse({ description: "Connection test result returned" })
  @ApiBadRequestResponse({ description: "Invalid configuration" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Insufficient organization role" })
  @ApiNotFoundResponse({ description: "Data source not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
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
  @ApiOperation({
    summary: "Pause a data source (owner/admin)",
    description: `
**Pause Data Source Sync**

Pauses sync/ingest activity for a data source.

**Security:** Requires valid access token + owner/admin role.

**Error Handling:** \`400/401/403/404/500\` depending on validation/auth/permissions/state.
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiParam({ name: "dataSourceId", description: "Data source ID" })
  @ApiOkResponse({ description: "Data source paused" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Insufficient organization role" })
  @ApiNotFoundResponse({ description: "Data source not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async pause(@HttpUserId() userId: string, @Param() params: DataSourceParamDto, @Req() req: ReqWithId) {
    return this.pauseSource.execute({ organizationId: params.organizationId, dataSourceId: params.dataSourceId, actorUserId: userId, requestId: RequestContextUtil.getRequestId(req as any) });
  }

  @Post(":dataSourceId/resume")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Resume a data source (owner/admin)",
    description: `
**Resume Data Source Sync**

Resumes sync/ingest activity for a paused data source.

**Security:** Requires valid access token + owner/admin role.

**Error Handling:** \`400/401/403/404/500\` depending on validation/auth/permissions/state.
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiParam({ name: "dataSourceId", description: "Data source ID" })
  @ApiOkResponse({ description: "Data source resumed" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Insufficient organization role" })
  @ApiNotFoundResponse({ description: "Data source not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async resume(@HttpUserId() userId: string, @Param() params: DataSourceParamDto, @Req() req: ReqWithId) {
    return this.resumeSource.execute({ organizationId: params.organizationId, dataSourceId: params.dataSourceId, actorUserId: userId, requestId: RequestContextUtil.getRequestId(req as any) });
  }

  @Delete(":dataSourceId")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Delete a data source (owner/admin)",
    description: `
**Delete Data Source**

Deletes/disconnects a data source registration and related sync configuration (per domain rules).

**Security:**
- Requires valid access token + owner/admin role
- Action should be audited

**Error Handling:** \`400/401/403/404/500\`.
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiParam({ name: "dataSourceId", description: "Data source ID" })
  @ApiOkResponse({ description: "Data source deleted" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Insufficient organization role" })
  @ApiNotFoundResponse({ description: "Data source not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async remove(@HttpUserId() userId: string, @Param() params: DataSourceParamDto, @Req() req: ReqWithId) {
    return this.deleteSource.execute({ organizationId: params.organizationId, dataSourceId: params.dataSourceId, actorUserId: userId, requestId: RequestContextUtil.getRequestId(req as any) });
  }

  @Post(":dataSourceId/connectors")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @ApiOperation({
    summary: "Register a connector identity for a data source (owner/admin)",
    description: `
**Register Connector Identity**

Creates a connector identity for a data source and issues a one-time connector credential.

**Process:**
1. Authenticates caller and enforces owner/admin role
2. Creates connector identity bound to the data source
3. Generates a one-time connector credential
4. Stores only credential hash (never cleartext)
5. Returns connector info + one-time credential (shown once)

**Security:**
- Requires valid access token + owner/admin role
- Credential is returned only once; store it securely
- Server stores hash only and never logs the credential

**Error Handling:**
- \`400\`: Validation/state error
- \`401\`: Missing or invalid access token
- \`403\`: Insufficient organization role
- \`404\`: Data source not found
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiParam({ name: "dataSourceId", description: "Data source ID" })
  @ApiOkResponse({ description: "Connector registered (credential shown once)" })
  @ApiBadRequestResponse({ description: "Validation/state error" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Insufficient organization role" })
  @ApiNotFoundResponse({ description: "Data source not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async createConnector(@HttpUserId() userId: string, @Param() params: DataSourceParamDto, @Req() req: ReqWithId) {
    return this.registerConnector.execute({ organizationId: params.organizationId, dataSourceId: params.dataSourceId, actorUserId: userId, requestId: RequestContextUtil.getRequestId(req as any) });
  }

  @Post(":dataSourceId/rotate-credential")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Rotate a data source credential (owner/admin)",
    description: `
**Rotate Data Source Credential**

Replaces the stored source credential with a new encrypted secret.

**Process:**
1. Authenticates caller and enforces owner/admin role
2. Validates new credential payload
3. Encrypts and stores the new credential
4. Marks previous credential as rotated/revoked (per implementation)
5. Returns safe success/result (no secret)

**Security:**
- Requires valid access token + owner/admin role
- Secret is encrypted at rest and never returned
- Action should be audited

**Error Handling:**
- \`400\`: Validation error
- \`401\`: Missing or invalid access token
- \`403\`: Insufficient organization role
- \`404\`: Data source not found
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiParam({ name: "dataSourceId", description: "Data source ID" })
  @ApiBody({ type: RotateDataSourceCredentialDto })
  @ApiOkResponse({ description: "Credential rotated (secret not returned)" })
  @ApiBadRequestResponse({ description: "Validation error" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Insufficient organization role" })
  @ApiNotFoundResponse({ description: "Data source not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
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
  @ApiOperation({
    summary: "List sync dead-letter/rejected events (metadata only)",
    description: `
**List Sync Dead Letters**

Returns rejected/failed sync events for operator review.

**Security:**
- Requires valid access token + owner/admin role
- Returns metadata/safe payload views (no secrets)

**Error Handling:** \`401/403/404/500\`.
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiParam({ name: "dataSourceId", description: "Data source ID" })
  @ApiOkResponse({ description: "Dead letters returned" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Insufficient organization role" })
  @ApiNotFoundResponse({ description: "Data source not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async deadLetters(@Param() params: DataSourceParamDto) {
    return this.listDeadLetters.execute(params.organizationId, params.dataSourceId);
  }

  @Post(":dataSourceId/dead-letters/:deadLetterId/resolve")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Mark a dead-letter as resolved (operator action)",
    description: `
**Resolve Dead Letter**

Marks a dead-letter record as resolved after operator review/remediation.

**Security:** Requires valid access token + owner/admin role. Action should be audited.

**Error Handling:** \`400/401/403/404/500\`.
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiParam({ name: "dataSourceId", description: "Data source ID" })
  @ApiParam({ name: "deadLetterId", description: "Dead-letter record ID" })
  @ApiOkResponse({ description: "Dead letter resolved" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Insufficient organization role" })
  @ApiNotFoundResponse({ description: "Data source/dead letter not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async resolveDead(@HttpUserId() actorUserId: string, @Param() params: any, @Req() req: ReqWithId) {
    return this.resolveDeadLetter.execute({ organizationId: params.organizationId, dataSourceId: params.dataSourceId, deadLetterId: params.deadLetterId, actorUserId, requestId: RequestContextUtil.getRequestId(req as any) });
  }

  @Post(":dataSourceId/dead-letters/replay")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Queue dead-letter replay through ingest",
    description: `
**Queue Dead-Letter Replay**

Enqueues a background replay of unresolved dead-letter events for a data source.

**Process:**
1. Authenticates caller and enforces owner/admin role
2. Validates the data source exists in the organization
3. Enqueues a BullMQ replay job (deduped by data source)
4. Worker re-runs ingest/idempotency handling for replayable events

**Security:** Requires valid access token + owner/admin role. Action is audited.

**Error Handling:** \`400/401/403/404/500\`.
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiParam({ name: "dataSourceId", description: "Data source ID" })
  @ApiOkResponse({ description: "Dead-letter replay queued" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Insufficient organization role" })
  @ApiNotFoundResponse({ description: "Data source not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async replayDead(@HttpUserId() actorUserId: string, @Param() params: DataSourceParamDto, @Req() req: ReqWithId) {
    return this.enqueueSyncDeadLetterReplay.execute({ organizationId: params.organizationId, dataSourceId: params.dataSourceId, actorUserId, requestId: RequestContextUtil.getRequestId(req as any) });
  }

  @Post(":dataSourceId/sync/backfill-clickhouse")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Queue ClickHouse backfill (chunked/idempotent)",
    description: `
**Queue ClickHouse Backfill**

Enqueues a chunked Postgres-to-ClickHouse backfill job for the selected data source (idempotent).

**Process:**
1. Authenticates caller and enforces owner/admin role
2. Validates the data source exists in the organization
3. Enqueues a BullMQ backfill job (deduped by data source + cursor mode)
4. Worker reads backfill cursor/config (or resets cursor when requested)
5. Worker reads rows/events in chunks and upserts into ClickHouse idempotently

**Request Notes:**
- \`resetCursor\` (optional): restart backfill from beginning
- \`limit\` (optional): chunk size override

**Security:**
- Requires valid access token + owner/admin role
- Action is audited

**Error Handling:** \`400/401/403/404/500\`.
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiParam({ name: "dataSourceId", description: "Data source ID" })
  @ApiBody({ schema: { type: 'object', properties: { resetCursor: { type: 'boolean', example: false }, limit: { type: 'number', example: 500 } } } })
  @ApiOkResponse({ description: "Backfill job queued" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Insufficient organization role" })
  @ApiNotFoundResponse({ description: "Data source not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async backfill(@HttpUserId() userId: string, @Param() params: DataSourceParamDto, @Body() body: { resetCursor?: boolean; limit?: number }, @Req() req: ReqWithId) {
    return this.enqueueClickHouseBackfill.execute({ organizationId: params.organizationId, dataSourceId: params.dataSourceId, actorUserId: userId, requestId: RequestContextUtil.getRequestId(req as any), resetCursor: !!body?.resetCursor, limit: body?.limit });
  }

  @Post(":dataSourceId/sync/reset")
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Reset sync checkpoints (force resnapshot on next cycle)",
    description: `
**Reset Sync Checkpoints**

Clears/resets sync checkpoints for a data source so the next connector cycle performs a fresh snapshot/resync as configured.

**Use Cases:**
- Recover from bad checkpoint state
- Force resnapshot after schema/config changes

**Security:**
- Requires valid access token + owner/admin role
- Action should be audited

**Error Handling:** \`400/401/403/404/500\`.
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiParam({ name: "dataSourceId", description: "Data source ID" })
  @ApiOkResponse({ description: "Sync checkpoints reset" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Insufficient organization role" })
  @ApiNotFoundResponse({ description: "Data source not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async reset(@HttpUserId() actorUserId: string, @Param() params: DataSourceParamDto, @Req() req: ReqWithId) {
    return this.resetSync.execute({ organizationId: params.organizationId, dataSourceId: params.dataSourceId, actorUserId, requestId: RequestContextUtil.getRequestId(req as any) });
  }
}
