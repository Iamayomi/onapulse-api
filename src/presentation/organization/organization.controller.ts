import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBadRequestResponse, ApiBearerAuth, ApiBody, ApiForbiddenResponse, ApiInternalServerErrorResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiParam, ApiTags, ApiUnauthorizedResponse } from "@nestjs/swagger";
import { MembershipRole } from "@/common";
import { HttpUserId } from "@/common/decorators/auth.decorator";
import { OrgRoles } from "@/common/decorators/organization.decorator";
import { BearerTokenGuard } from "@/infrastructure/auth/guards/bearer-token.guard";
import { OrganizationContextGuard } from "@/infrastructure/auth/guards/organization-context.guard";
import { RequestContextUtil } from "@/common/utils/request-context.utils";
import { CreateOrganizationUseCase } from "@/domain/organization/use-cases/create-organization.usecase";
import { GetOrganizationUseCase } from "@/domain/organization/use-cases/get-organization.usecase";
import { ListMyOrganizationsUseCase } from "@/domain/organization/use-cases/list-my-organizations.usecase";
import { ListOrganizationMembersUseCase } from "@/domain/organization/use-cases/list-organization-members.usecase";
import { AddOrganizationMemberUseCase } from "@/domain/organization/use-cases/add-organization-member.usecase";
import { UpdateOrganizationMemberRoleUseCase } from "@/domain/organization/use-cases/update-organization-member-role.usecase";
import { RemoveOrganizationMemberUseCase } from "@/domain/organization/use-cases/remove-organization-member.usecase";
import { TransferOrganizationOwnershipUseCase } from "@/domain/organization/use-cases/transfer-organization-ownership.usecase";
import {
  AddOrganizationMemberDto,
  CreateOrganizationDto,
  ListOrganizationMembersQueryDto,
  OrganizationIdParamDto,
  OrganizationMemberParamDto,
  TransferOrganizationOwnershipDto,
  UpdateOrganizationMemberRoleDto,
} from "./dto/organization.dto";

type ReqWithId = { headers: Record<string, string | string[] | undefined> };

@ApiTags("Organizations")
@ApiBearerAuth()
@UseGuards(BearerTokenGuard)
@Controller("organizations")
export class OrganizationController {
  constructor(
    private readonly createOrganization: CreateOrganizationUseCase,
    private readonly getOrganization: GetOrganizationUseCase,
    private readonly listMyOrganizations: ListMyOrganizationsUseCase,
    private readonly listMembers: ListOrganizationMembersUseCase,
    private readonly addMember: AddOrganizationMemberUseCase,
    private readonly updateMemberRole: UpdateOrganizationMemberRoleUseCase,
    private readonly removeMember: RemoveOrganizationMemberUseCase,
    private readonly transferOwnership: TransferOrganizationOwnershipUseCase,
  ) {}

  @Post()
  @ApiOperation({
    summary: "Create an organization (workspace)",
    description: `
**Create Organization**

Creates a new organization (workspace) and assigns the creator as owner.

**Process:**
1. Authenticates the caller
2. Validates organization payload (name/slug rules)
3. Creates the organization record
4. Creates owner membership for the creator
5. Returns the created organization

**Security:**
- Requires a valid access token
- Creator becomes organization owner

**Error Handling:**
- \`400\`: Validation error
- \`401\`: Missing or invalid access token
- \`409\`: Slug/name conflict (if applicable)
- \`500\`: Internal server error
    `,
  })
  @ApiBody({ type: CreateOrganizationDto })
  @ApiOkResponse({ description: "Organization created" })
  @ApiBadRequestResponse({ description: "Validation error" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async create(
    @HttpUserId() userId: string,
    @Body() dto: CreateOrganizationDto,
    @Req() req: ReqWithId,
  ) {
    return this.createOrganization.execute({
      userId,
      name: dto.name,
      slug: dto.slug,
      requestId: RequestContextUtil.getRequestId(req as any),
    });
  }

  @Get("mine")
  @ApiOperation({
    summary: "List organizations the authenticated user belongs to",
    description: `
**List My Organizations**

Returns organizations where the authenticated user has an active membership.

**Process:**
1. Authenticates the caller
2. Resolves memberships for the current user
3. Returns organization list/views

**Security:**
- Requires a valid access token
- Results are scoped to the caller's memberships

**Error Handling:**
- \`401\`: Missing or invalid access token
- \`500\`: Internal server error
    `,
  })
  @ApiOkResponse({ description: "Organizations list returned" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async mine(@HttpUserId() userId: string) {
    return this.listMyOrganizations.execute({ userId });
  }

  @Get(":organizationId")
  @UseGuards(OrganizationContextGuard)
  @ApiOperation({
    summary: "Get an organization (membership required)",
    description: `
**Get Organization**

Returns organization details for a specific organization.

**Process:**
1. Authenticates caller and resolves organization context
2. Verifies active membership in the target organization
3. Loads organization details
4. Returns organization view

**Security:**
- Requires a valid access token
- Requires active organization membership (tenant boundary enforced)

**Error Handling:**
- \`401\`: Missing or invalid access token
- \`403\`: No active membership / forbidden
- \`404\`: Organization not found
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiOkResponse({ description: "Organization returned" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "No active organization membership" })
  @ApiNotFoundResponse({ description: "Organization not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async getOne(
    @HttpUserId() userId: string,
    @Param() params: OrganizationIdParamDto,
  ) {
    return this.getOrganization.execute({
      organizationId: params.organizationId,
      userId,
    });
  }

  @Get(":organizationId/members")
  @UseGuards(OrganizationContextGuard)
  @ApiOperation({
    summary: "List organization members (membership required)",
    description: `
**List Organization Members**

Returns a paginated list of members in an organization.

**Process:**
1. Authenticates caller and validates org context/membership
2. Validates pagination query params
3. Loads organization members
4. Returns paginated member list

**Security:**
- Requires a valid access token
- Requires active organization membership

**Error Handling:**
- \`400\`: Invalid query parameters
- \`401\`: Missing or invalid access token
- \`403\`: No active organization membership
- \`404\`: Organization not found
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiOkResponse({ description: "Organization members returned" })
  @ApiBadRequestResponse({ description: "Invalid query parameters" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "No active organization membership" })
  @ApiNotFoundResponse({ description: "Organization not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async listOrganizationMembers(
    @HttpUserId() userId: string,
    @Param() params: OrganizationIdParamDto,
    @Query() query: ListOrganizationMembersQueryDto,
  ) {
    return this.listMembers.execute({
      organizationId: params.organizationId,
      userId,
      page: query.page ?? 1,
      limit: query.limit ?? 20,
    });
  }

  @Post(":organizationId/members")
  @UseGuards(OrganizationContextGuard)
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @ApiOperation({
    summary: "Add a member by existing account email (owner/admin)",
    description: `
**Add Organization Member**

Adds an existing user to the organization by email with a selected role.

**Process:**
1. Authenticates caller and validates org context
2. Verifies caller has owner/admin role in the organization
3. Validates payload (email/role)
4. Finds target user by email and creates membership
5. Returns membership/result

**Security:**
- Requires a valid access token
- Requires active membership + owner/admin role
- Tenant boundary is enforced by organization context

**Error Handling:**
- \`400\`: Validation error
- \`401\`: Missing or invalid access token
- \`403\`: Insufficient organization role
- \`404\`: Organization or target user not found
- \`409\`: User is already a member (if applicable)
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiBody({ type: AddOrganizationMemberDto })
  @ApiOkResponse({ description: "Member added" })
  @ApiBadRequestResponse({ description: "Validation error" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Insufficient organization role" })
  @ApiNotFoundResponse({ description: "Organization or target user not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async addOrganizationMember(
    @HttpUserId() userId: string,
    @Param() params: OrganizationIdParamDto,
    @Body() dto: AddOrganizationMemberDto,
    @Req() req: ReqWithId,
  ) {
    return this.addMember.execute({
      organizationId: params.organizationId,
      actorUserId: userId,
      email: dto.email,
      role: dto.role,
      requestId: RequestContextUtil.getRequestId(req as any),
    });
  }

  @Patch(":organizationId/members/:memberUserId/role")
  @UseGuards(OrganizationContextGuard)
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @ApiOperation({
    summary: "Change a member role (owner/admin; owner-only for owner role)",
    description: `
**Update Organization Member Role**

Changes a member's role within the organization.

**Process:**
1. Authenticates caller and validates org context
2. Verifies caller role permissions (owner/admin; owner-only for owner assignment/removal constraints as applicable)
3. Validates target member and requested role
4. Applies role change with ownership invariants enforced
5. Returns updated membership/result

**Security:**
- Requires a valid access token
- Requires active membership + sufficient org role
- Owner invariants are enforced (e.g. cannot leave org ownerless)

**Error Handling:**
- \`400\`: Validation error or invalid role transition
- \`401\`: Missing or invalid access token
- \`403\`: Insufficient organization role
- \`404\`: Organization/member not found
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiParam({ name: "memberUserId", description: "Target member user ID" })
  @ApiBody({ type: UpdateOrganizationMemberRoleDto })
  @ApiOkResponse({ description: "Member role updated" })
  @ApiBadRequestResponse({ description: "Validation error or invalid role transition" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Insufficient organization role" })
  @ApiNotFoundResponse({ description: "Organization/member not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async changeMemberRole(
    @HttpUserId() userId: string,
    @Param() params: OrganizationMemberParamDto,
    @Body() dto: UpdateOrganizationMemberRoleDto,
    @Req() req: ReqWithId,
  ) {
    return this.updateMemberRole.execute({
      organizationId: params.organizationId,
      actorUserId: userId,
      memberUserId: params.memberUserId,
      role: dto.role,
      requestId: RequestContextUtil.getRequestId(req as any),
    });
  }

  @Delete(":organizationId/members/:memberUserId")
  @UseGuards(OrganizationContextGuard)
  @OrgRoles(MembershipRole.OWNER, MembershipRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Revoke a member (owner/admin; owner-only for owner target)",
    description: `
**Revoke Organization Member**

Removes/revokes a member from an organization.

**Process:**
1. Authenticates caller and validates org context
2. Verifies caller permissions (owner/admin; owner-target rules enforced)
3. Validates target membership
4. Revokes membership while enforcing owner invariants
5. Returns result

**Security:**
- Requires a valid access token
- Requires active membership + sufficient org role
- Ownership safety rules prevent orphaning the organization

**Error Handling:**
- \`400\`: Invalid request or ownership invariant violation
- \`401\`: Missing or invalid access token
- \`403\`: Insufficient organization role
- \`404\`: Organization/member not found
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiParam({ name: "memberUserId", description: "Target member user ID" })
  @ApiOkResponse({ description: "Member revoked" })
  @ApiBadRequestResponse({ description: "Invalid request or ownership invariant violation" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Insufficient organization role" })
  @ApiNotFoundResponse({ description: "Organization/member not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async revokeMember(
    @HttpUserId() userId: string,
    @Param() params: OrganizationMemberParamDto,
    @Req() req: ReqWithId,
  ) {
    return this.removeMember.execute({
      organizationId: params.organizationId,
      actorUserId: userId,
      memberUserId: params.memberUserId,
      requestId: RequestContextUtil.getRequestId(req as any),
    });
  }

  @Post(":organizationId/transfer-ownership")
  @UseGuards(OrganizationContextGuard)
  @OrgRoles(MembershipRole.OWNER)
  @ApiOperation({
    summary: "Transfer organization ownership (owner only)",
    description: `
**Transfer Organization Ownership**

Transfers organization ownership from the current owner to another member.

**Process:**
1. Authenticates caller and validates org context
2. Verifies caller is the current organization owner
3. Validates target member eligibility
4. Transfers owner role and applies role changes atomically/safely
5. Returns transfer result

**Security:**
- Requires a valid access token
- Owner role required
- Owner invariants enforced (organization must retain an owner)

**Error Handling:**
- \`400\`: Validation error or invalid transfer request
- \`401\`: Missing or invalid access token
- \`403\`: Only organization owner can transfer ownership
- \`404\`: Organization/member not found
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "organizationId", description: "Organization ID" })
  @ApiBody({ type: TransferOrganizationOwnershipDto })
  @ApiOkResponse({ description: "Ownership transferred" })
  @ApiBadRequestResponse({ description: "Validation error or invalid transfer request" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Only organization owner can transfer ownership" })
  @ApiNotFoundResponse({ description: "Organization/member not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async transferOrganizationOwnership(
    @HttpUserId() userId: string,
    @Param() params: OrganizationIdParamDto,
    @Body() dto: TransferOrganizationOwnershipDto,
    @Req() req: ReqWithId,
  ) {
    return this.transferOwnership.execute({
      organizationId: params.organizationId,
      actorUserId: userId,
      newOwnerUserId: dto.newOwnerUserId,
      requestId: RequestContextUtil.getRequestId(req as any),
    });
  }
}
