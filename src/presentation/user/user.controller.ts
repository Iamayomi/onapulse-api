import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
} from "@nestjs/common";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";
import { GetUserUseCase } from "@/domain/user/use-cases/get-user.usecase";
import { GetCurrentUserUseCase } from "@/domain/user/use-cases/get-current-user.usecase";
import { ListUsersUseCase } from "@/domain/user/use-cases/list-users.usecase";
import { DeleteAccountUseCase } from "@/domain/user/use-cases/delete-account.usecase";
import { RestoreUserUseCase } from "@/domain/user/use-cases/restore-user.usecase";
import { SuspendUserUseCase } from "@/domain/user/use-cases/suspend-user.usecase";
import { ActivateUserUseCase } from "@/domain/user/use-cases/activate-user.usecase";
import { UpdateUserUseCase } from "@/domain/user/use-cases/update-user.usecase";
import { BearerTokenGuard } from "@/infrastructure/auth/guards/bearer-token.guard";
import { RolesGuard } from "@/infrastructure/auth/guards/roles.guard";
import { Roles } from "@/common/decorators/roles.decorator";
import { HttpUserId } from "@/common/decorators/auth.decorator";
import { UserRole } from "@/common";
import {
  GetUserDto,
  ListUsersQueryDto,
  SuspendUserBodyDto,
  ActivateUserDto,
  UpdateUserAdminDto,
  DeleteUserQueryDto,
} from "./dto/user.dto";

@ApiTags("Users")
@Controller("users")
export class UserController {
  constructor(
    private readonly getUserUseCase: GetUserUseCase,
    private readonly getCurrentUserUseCase: GetCurrentUserUseCase,
    private readonly listUsersUseCase: ListUsersUseCase,
    private readonly deleteAccountUseCase: DeleteAccountUseCase,
    private readonly restoreUserUseCase: RestoreUserUseCase,
    private readonly suspendUserUseCase: SuspendUserUseCase,
    private readonly activateUserUseCase: ActivateUserUseCase,
    private readonly updateUserUseCase: UpdateUserUseCase,
  ) {}

  @Get("me")
  @UseGuards(BearerTokenGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Get current user profile",
    description:
      "Returns the authenticated user's profile including account details and preferences.",
  })
  async getMe(@HttpUserId() userId: string) {
    return this.getCurrentUserUseCase.execute({ userId });
  }

  @Get()
  @UseGuards(BearerTokenGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "List users (admin only)",
    description:
      "Returns a paginated list of all users, optionally filtered by email or status. Pass includeDeleted=true to include soft-deleted users. Restricted to admin roles.",
  })
  async listUsers(@Query() query: ListUsersQueryDto) {
    return this.listUsersUseCase.execute({
      email: query.email,
      status: query.status,
      includeDeleted: query.includeDeleted,
      page: query.page ?? 1,
      limit: query.limit ?? 10,
    });
  }

  @Delete(":id")
  @UseGuards(BearerTokenGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Delete a user (admin only)",
    description:
      "Soft-deletes the specified user by default. Pass ?permanent=true to hard-delete the user permanently. Restricted to admin roles.",
  })
  async deleteUser(
    @Param() params: GetUserDto,
    @Query() query: DeleteUserQueryDto,
  ) {
    return this.deleteAccountUseCase.execute({
      userId: params.id,
      permanent: query.permanent,
    });
  }

  @Post(":id/restore")
  @UseGuards(BearerTokenGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Restore a soft-deleted user (admin only)",
    description:
      "Restores a previously soft-deleted user account. Restricted to admin roles.",
  })
  async restoreUser(@Param() params: GetUserDto) {
    return this.restoreUserUseCase.execute({ userId: params.id });
  }

  @Patch(":id/suspend")
  @UseGuards(BearerTokenGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Suspend a user (admin only)",
    description:
      "Suspends the specified user's account. Restricted to admin roles.",
  })
  async suspendUser(
    @Param() params: GetUserDto,
    @Body() body: SuspendUserBodyDto,
  ) {
    return this.suspendUserUseCase.execute({
      userId: params.id,
      reason: body.reason,
    });
  }

  @Patch(":id/activate")
  @UseGuards(BearerTokenGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Activate a user (admin only)",
    description:
      "Reactivates a suspended user's account. Restricted to admin roles.",
  })
  async activateUser(
    @Param() params: GetUserDto,
    @Body() body: ActivateUserDto,
  ) {
    return this.activateUserUseCase.execute({ userId: params.id });
  }

  @Patch(":id")
  @UseGuards(BearerTokenGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Update a user (admin only)",
    description:
      "Updates a user's roles and/or status. Restricted to admin roles.",
  })
  async updateUser(
    @Param() params: GetUserDto,
    @Body() body: UpdateUserAdminDto,
  ) {
    return this.updateUserUseCase.execute({ ...body, id: params.id });
  }

  @Get(":id")
  @UseGuards(BearerTokenGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Get user by ID",
    description: "Returns a user's public profile by their unique identifier.",
  })
  async getUser(@Param() id: GetUserDto) {
    return this.getUserUseCase.execute(id);
  }
}
