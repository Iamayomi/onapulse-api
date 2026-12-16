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
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiOkResponse,
  ApiBadRequestResponse,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiInternalServerErrorResponse,
  ApiParam,
  ApiBody,
} from "@nestjs/swagger";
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
    description: `
**Get Current Authenticated User**

Returns the profile for the currently authenticated user.

**Process:**
1. Authenticates request via bearer access token
2. Resolves the user ID from the authenticated session/context
3. Loads the current user record
4. Returns a safe user profile view

**Use Cases:**
- App bootstrap/session hydration after login
- Profile/settings screen initial load
- Verifying current account status/role on the client

**Security:**
- Requires a valid access token
- Returns only safe user fields (no secrets/password hashes)

**Error Handling:**
- \`401\`: Missing, invalid, or expired access token
- \`404\`: Authenticated user record not found
- \`500\`: Internal server error
    `,
  })
  @ApiOkResponse({ description: "Current user profile returned" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiNotFoundResponse({ description: "User not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async getMe(@HttpUserId() userId: string) {
    return this.getCurrentUserUseCase.execute({ userId });
  }

  @Get()
  @UseGuards(BearerTokenGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "List users (admin only)",
    description: `
**List Users (Admin)**

Returns a paginated list of users for administrative management.

**Process:**
1. Authenticates request and verifies admin role
2. Validates query filters/pagination params
3. Queries users with optional filters (email/status/includeDeleted)
4. Returns paginated results

**Query Parameters:**
- \`email\` (optional): filter by email
- \`status\` (optional): filter by user status
- \`includeDeleted\` (optional): include soft-deleted users
- \`page\` / \`limit\` (optional): pagination controls

**Security:**
- Requires a valid access token
- Restricted to admin role (\`ADMIN\`)

**Error Handling:**
- \`400\`: Invalid query parameters
- \`401\`: Missing or invalid access token
- \`403\`: Insufficient role/permissions
- \`500\`: Internal server error
    `,
  })
  @ApiOkResponse({ description: "Paginated users list returned" })
  @ApiBadRequestResponse({ description: "Invalid query parameters" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Admin role required" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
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
    description: `
**Delete User (Admin)**

Deletes a user account by ID. Supports soft-delete (default) and permanent delete.

**Process:**
1. Authenticates request and verifies admin role
2. Validates target user ID and delete mode
3. Performs soft-delete by default, or hard-delete when \`permanent=true\`
4. Returns deletion result

**Delete Modes:**
- Default (no \`permanent\` query): soft-delete (recoverable via restore endpoint)
- \`permanent=true\`: hard-delete (irreversible)

**Security:**
- Requires a valid access token
- Restricted to admin role
- Use permanent deletion with caution

**Error Handling:**
- \`400\`: Invalid request parameters
- \`401\`: Missing or invalid access token
- \`403\`: Insufficient role/permissions
- \`404\`: User not found
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "id", description: "Target user ID" })
  @ApiOkResponse({ description: "User deleted (soft or permanent)" })
  @ApiBadRequestResponse({ description: "Invalid request parameters" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Admin role required" })
  @ApiNotFoundResponse({ description: "User not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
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
    description: `
**Restore Soft-Deleted User (Admin)**

Restores a previously soft-deleted user account.

**Process:**
1. Authenticates request and verifies admin role
2. Validates target user ID
3. Restores the soft-deleted user record (if eligible)
4. Returns restored user/result

**Notes:**
- Only applicable to soft-deleted users
- Permanently deleted users cannot be restored

**Security:**
- Requires a valid access token
- Restricted to admin role

**Error Handling:**
- \`400\`: Invalid request or user cannot be restored
- \`401\`: Missing or invalid access token
- \`403\`: Insufficient role/permissions
- \`404\`: User not found
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "id", description: "Target user ID" })
  @ApiOkResponse({ description: "User restored successfully" })
  @ApiBadRequestResponse({ description: "Invalid request or user cannot be restored" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Admin role required" })
  @ApiNotFoundResponse({ description: "User not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async restoreUser(@Param() params: GetUserDto) {
    return this.restoreUserUseCase.execute({ userId: params.id });
  }

  @Patch(":id/suspend")
  @UseGuards(BearerTokenGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Suspend a user (admin only)",
    description: `
**Suspend User Account (Admin)**

Suspends a user's account to block sign-in/access according to platform rules.

**Process:**
1. Authenticates request and verifies admin role
2. Validates target user ID and optional suspension reason
3. Updates user status to suspended
4. Returns updated result

**Request Notes:**
- \`reason\` (body) can be provided for audit/operational context

**Security:**
- Requires a valid access token
- Restricted to admin role
- Suspension actions should be auditable

**Error Handling:**
- \`400\`: Invalid request payload
- \`401\`: Missing or invalid access token
- \`403\`: Insufficient role/permissions
- \`404\`: User not found
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "id", description: "Target user ID" })
  @ApiBody({ type: SuspendUserBodyDto, required: false })
  @ApiOkResponse({ description: "User suspended successfully" })
  @ApiBadRequestResponse({ description: "Invalid request payload" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Admin role required" })
  @ApiNotFoundResponse({ description: "User not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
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
    description: `
**Activate User Account (Admin)**

Reactivates a previously suspended/inactive user account (per allowed state transitions).

**Process:**
1. Authenticates request and verifies admin role
2. Validates target user ID and request payload
3. Updates user status to active (when transition is allowed)
4. Returns updated result

**Security:**
- Requires a valid access token
- Restricted to admin role

**Error Handling:**
- \`400\`: Invalid request or invalid state transition
- \`401\`: Missing or invalid access token
- \`403\`: Insufficient role/permissions
- \`404\`: User not found
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "id", description: "Target user ID" })
  @ApiBody({ type: ActivateUserDto, required: false })
  @ApiOkResponse({ description: "User activated successfully" })
  @ApiBadRequestResponse({ description: "Invalid request or invalid state transition" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Admin role required" })
  @ApiNotFoundResponse({ description: "User not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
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
    description: `
**Update User (Admin)**

Updates administrative user fields such as roles and/or status.

**Process:**
1. Authenticates request and verifies admin role
2. Validates target user ID and update payload
3. Applies permitted updates (roles/status)
4. Returns updated user/result

**Request Notes:**
- Only fields supported by \`UpdateUserAdminDto\` are accepted
- Role/status changes should follow domain validation rules

**Security:**
- Requires a valid access token
- Restricted to admin role
- Privileged changes should be audited

**Error Handling:**
- \`400\`: Invalid request payload
- \`401\`: Missing or invalid access token
- \`403\`: Insufficient role/permissions
- \`404\`: User not found
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "id", description: "Target user ID" })
  @ApiBody({ type: UpdateUserAdminDto })
  @ApiOkResponse({ description: "User updated successfully" })
  @ApiBadRequestResponse({ description: "Invalid request payload" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiForbiddenResponse({ description: "Admin role required" })
  @ApiNotFoundResponse({ description: "User not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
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
    description: `
**Get User by ID**

Returns a user's profile by unique identifier.

**Process:**
1. Authenticates request via bearer access token
2. Validates the requested user ID
3. Loads the user record
4. Returns a safe user view

**Security:**
- Requires a valid access token
- Response should expose only safe/public profile fields

**Error Handling:**
- \`400\`: Invalid user ID format
- \`401\`: Missing or invalid access token
- \`404\`: User not found
- \`500\`: Internal server error
    `,
  })
  @ApiParam({ name: "id", description: "User ID" })
  @ApiOkResponse({ description: "User profile returned" })
  @ApiBadRequestResponse({ description: "Invalid user ID format" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiNotFoundResponse({ description: "User not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async getUser(@Param() id: GetUserDto) {
    return this.getUserUseCase.execute(id);
  }
}
