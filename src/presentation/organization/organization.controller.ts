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
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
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
  @ApiOperation({ summary: "Create an organization (workspace)" })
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
  @ApiOperation({ summary: "List organizations the authenticated user belongs to" })
  async mine(@HttpUserId() userId: string) {
    return this.listMyOrganizations.execute({ userId });
  }

  @Get(":organizationId")
  @UseGuards(OrganizationContextGuard)
  @ApiOperation({ summary: "Get an organization (membership required)" })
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
  @ApiOperation({ summary: "List organization members (membership required)" })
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
  @ApiOperation({ summary: "Add a member by existing account email (owner/admin)" })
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
  @ApiOperation({ summary: "Change a member role (owner/admin; owner-only for owner role)" })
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
  @ApiOperation({ summary: "Revoke a member (owner/admin; owner-only for owner target)" })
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
  @ApiOperation({ summary: "Transfer organization ownership (owner only)" })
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
