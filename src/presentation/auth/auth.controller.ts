import {
  Controller,
  Post,
  Body,
  Req,
  UseGuards,
  HttpCode,
  HttpStatus,
} from "@nestjs/common";
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiResponse,
  ApiBody,
  ApiBadRequestResponse,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
} from "@nestjs/swagger";
import { LoginUseCase } from "@/domain/auth/use-cases/login.usecase";
import { RegisterUseCase } from "@/domain/auth/use-cases/register.usecase";
import { RefreshTokenUseCase } from "@/domain/auth/use-cases/refresh-token.usecase";
import { LogoutUseCase } from "@/domain/auth/use-cases/logout.usecase";
import { ForgotPasswordUseCase } from "@/domain/auth/use-cases/forgot-password.usecase";
import { ResetPasswordUseCase } from "@/domain/auth/use-cases/reset-password.usecase";
import { ChangePasswordUseCase } from "@/domain/auth/use-cases/change-password.usecase";
import { VerifyEmailUseCase } from "@/domain/auth/use-cases/verify-email.usecase";
import { GoogleAuthUseCase } from "@/domain/auth/use-cases/google-auth.usecase";
import { GitHubAuthUseCase } from "@/domain/auth/use-cases/github-auth.usecase";
import { AppleAuthUseCase } from "@/domain/auth/use-cases/apple-auth.usecase";
import { ResendVerificationUseCase } from "@/domain/auth/use-cases/resend-verification.usecase";
import { BearerTokenGuard } from "@/infrastructure/auth/guards/bearer-token.guard";
import { Public, HttpUserId } from "@/common/decorators/auth.decorator";
import { UserStatus } from "@/common";
import {
  LoginDto,
  RegisterDto,
  RefreshTokenDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  ChangePasswordDto,
  VerifyEmailDto,
  GoogleAuthDto,
  GitHubAuthDto,
  AppleAuthDto,
  ResendVerificationDto,
} from "./dto";

@ApiTags("Auth")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly loginUseCase: LoginUseCase,
    private readonly registerUseCase: RegisterUseCase,
    private readonly refreshTokenUseCase: RefreshTokenUseCase,
    private readonly logoutUseCase: LogoutUseCase,
    private readonly forgotPasswordUseCase: ForgotPasswordUseCase,
    private readonly resetPasswordUseCase: ResetPasswordUseCase,
    private readonly changePasswordUseCase: ChangePasswordUseCase,
    private readonly verifyEmailUseCase: VerifyEmailUseCase,
    private readonly googleAuthUseCase: GoogleAuthUseCase,
    private readonly githubAuthUseCase: GitHubAuthUseCase,
    private readonly appleAuthUseCase: AppleAuthUseCase,
    private readonly resendVerificationUseCase: ResendVerificationUseCase,
  ) {}

  // =====================================
  // LOGIN
  // =====================================

  @Public()
  @Post("login")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Login with email and password",
    description: `
**User Login Flow**

Authenticates a user with email/password and returns Onapulse session tokens.

**Process:**
1. Validates request payload (email format, required password)
2. Looks up the user by normalized email
3. Verifies the password hash
4. Checks account status and sign-in eligibility
5. Issues access + refresh tokens
6. Creates a session (device/IP metadata captured when available)
7. Returns the user profile and token pair

**Request Notes:**
- \`device_id\` / \`device_name\` are optional client metadata for device/security context
- Do not send biometric data; only a stable client-generated device identifier

**Token Usage:**
- \`access_token\`: send in \`Authorization: Bearer <token>\` for protected endpoints
- \`refresh_token\`: call \`POST /auth/refresh\` when the access token expires

**Account Status Handling:**
- \`active\`: login succeeds
- \`pending_verification\`: login may succeed but verification is still required by product flow
- \`suspended\` / \`inactive\`: login is blocked

**Security:**
- Failed auth attempts are handled without leaking sensitive details
- Sessions can be invalidated on logout
- Token values should never be logged

**Error Handling:**
- \`400\`: Validation error (invalid payload)
- \`401\`: Invalid credentials
- \`403\`: Account not allowed to sign in (suspended/locked/inactive)
- \`500\`: Internal server error
    `,
  })
  @ApiBody({
    type: LoginDto,
    examples: {
      basic: {
        summary: "Email/password login",
        value: {
          email: "user@example.com",
          password: "Password123!",
          device_id: "d7a2f6d0-6f2a-4d8d-9a2b-0d6f8b2c1a11",
          device_name: "Chrome on macOS",
        },
      },
    },
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Login successful",
    schema: {
      example: {
        success: true,
        statusCode: 200,
        message: "Login successful",
        data: {
          user: {
            id: "550e8400-e29b-41d4-a716-446655440000",
            email: "user@example.com",
            name: "John Doe",
            status: "active",
            email_verified: true,
            created_at: "2024-01-01T00:00:00.000Z",
            updated_at: "2024-01-01T00:00:00.000Z",
          },
          tokens: {
            access_token: "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9...",
            refresh_token: "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9...",
            expires_in: 900,
            token_type: "Bearer",
          },
        },
        timestamp: "2024-01-01T00:00:00.000Z",
      },
    },
  })
  @ApiBadRequestResponse({ description: "Validation error (missing/invalid fields)" })
  @ApiUnauthorizedResponse({ description: "Invalid email or password" })
  @ApiForbiddenResponse({ description: "Account is suspended, inactive, or locked" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async login(@Body() dto: LoginDto, @Req() req: { ip?: string; headers: Record<string, string | string[] | undefined> }) {
    const ua = req.headers["user-agent"];
    return this.loginUseCase.execute(dto, {
      ip_address: req.ip,
      device_info: Array.isArray(ua) ? ua[0] : ua,
      device_id: dto.device_id,
      device_name: dto.device_name,
    });
  }

  // =====================================
  // REGISTER
  // =====================================

  @Public()
  @Post("register")
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: "Register a new user account",
    description: `
**User Registration Flow**

Creates a new local (email/password) account and starts email verification.

**Process:**
1. Validates registration payload (email format, password rules)
2. Normalizes email and checks for existing accounts
3. Hashes the password securely
4. Creates the user in the pending/unverified state (per auth flow)
5. Generates and sends an email verification OTP
6. Returns the created user view and session tokens (per configured flow)

**What Happens Next:**
1. User receives a verification OTP by email
2. Frontend calls \`POST /auth/verify-email\`
3. Account becomes verified/active and onboarding can continue

**Validation Rules:**
- \`email\`: must be a valid email address
- \`password\`: 8-128 characters

**Security:**
- Passwords are never stored in plain text
- Verification OTPs are time-limited and attempt-limited
- API responses avoid unnecessary sensitive details

**Error Handling:**
- \`400\`: Validation error (invalid payload)
- \`409\`: Email already registered
- \`429\`: Too many requests / OTP throttling (if enforced)
- \`500\`: Internal server error
    `,
  })
  @ApiBody({
    type: RegisterDto,
    examples: {
      basic: {
        summary: "Register with email and password",
        value: { email: "user@example.com", password: "Password123!" },
      },
    },
  })
  @ApiResponse({
    status: HttpStatus.CREATED,
    description: "Registration successful (verification may be required)",
    schema: {
      example: {
        success: true,
        statusCode: 201,
        message: "User registered successfully",
        data: {
          user: {
            id: "550e8400-e29b-41d4-a716-446655440000",
            email: "user@example.com",
            name: null,
            status: "pending_verification",
            email_verified: false,
            created_at: "2024-01-01T00:00:00.000Z",
            updated_at: "2024-01-01T00:00:00.000Z",
          },
          tokens: {
            access_token: "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9...",
            refresh_token: "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9...",
            expires_in: 900,
            token_type: "Bearer",
          },
        },
        timestamp: "2024-01-01T00:00:00.000Z",
      },
    },
  })
  @ApiBadRequestResponse({ description: "Validation error (invalid payload)" })
  @ApiResponse({ status: HttpStatus.CONFLICT, description: "Email already registered" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async register(@Body() dto: RegisterDto) {
    return this.registerUseCase.execute(dto);
  }

  // =====================================
  // GOOGLE OAUTH
  // =====================================

  @Public()
  @Post("google")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Authenticate with Google (ID token)",
    description: `
**Google Sign-In Flow**

Authenticates or registers a user using a Google ID token from the client.

**Process:**
1. Validates request payload (\`id_token\` required)
2. Verifies the Google ID token server-side
3. Extracts verified identity claims (email, subject, profile fields when available)
4. Finds or creates the user account (per auth rules)
5. Issues Onapulse access/refresh tokens and creates a session
6. Returns the user profile and token pair

**Client Integration:**
- Obtain a Google \`id_token\` from Google Sign-In (web/mobile)
- Send it to this endpoint; backend performs verification
- Use returned Onapulse tokens for subsequent API calls

**Security:**
- Google token is verified server-side (never trust client-only identity)
- Only verified claims are used
- Session/device metadata may be recorded for security/audit

**Error Handling:**
- \`400\`: Validation error (missing/invalid payload)
- \`401\`: Invalid or expired Google token
- \`403\`: Account exists but is not allowed to sign in
- \`500\`: Internal server error
    `,
  })
  @ApiBody({
    type: GoogleAuthDto,
    examples: { basic: { summary: "Google ID token login", value: { id_token: "eyJhbGciOiJSUzI1NiIsImtpZCI6Ij..." } } },
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Google authentication successful",
    schema: { example: { success: true, statusCode: 200, message: "Google login successful", data: { user: { id: "550e8400-e29b-41d4-a716-446655440000", email: "user@gmail.com", name: "John Doe", status: "active", email_verified: true }, tokens: { access_token: "eyJ...", refresh_token: "eyJ...", expires_in: 900, token_type: "Bearer" } } } },
  })
  @ApiBadRequestResponse({ description: "Validation error (missing/invalid token payload)" })
  @ApiUnauthorizedResponse({ description: "Invalid or expired Google ID token" })
  @ApiForbiddenResponse({ description: "Account is not allowed to sign in" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async googleAuth(@Body() dto: GoogleAuthDto, @Req() req: { ip?: string; headers: Record<string, string | string[] | undefined> }) {
    const ua = req.headers["user-agent"];
    return this.googleAuthUseCase.execute(dto, {
      ip_address: req.ip,
      device_info: Array.isArray(ua) ? ua[0] : ua,
      device_id: dto.device_id,
      device_name: dto.device_name,
    });
  }

  // =====================================
  // GITHUB OAUTH
  // =====================================

  @Public()
  @Post("github")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Authenticate with GitHub (OAuth access token)",
    description: `
**GitHub Sign-In Flow**

Authenticates or registers a user using a GitHub OAuth access token.

**Process:**
1. Validates request payload (\`access_token\` required)
2. Verifies token with GitHub APIs server-side
3. Reads verified profile/email identity data
4. Finds or creates the user account (per auth rules)
5. Issues Onapulse access/refresh tokens and creates a session
6. Returns the user profile and token pair

**Client Integration:**
- Complete GitHub OAuth on the client
- Send the resulting GitHub access token to this endpoint
- Use returned Onapulse tokens for subsequent API calls

**Security:**
- Token is validated server-side against GitHub
- No third-party credentials are stored in plaintext
- Session/device metadata may be recorded for security/audit

**Error Handling:**
- \`400\`: Validation error (missing/invalid payload)
- \`401\`: Invalid or expired GitHub token
- \`403\`: Account exists but is not allowed to sign in
- \`500\`: Internal server error
    `,
  })
  @ApiBody({
    type: GitHubAuthDto,
    examples: { basic: { summary: "GitHub OAuth token login", value: { access_token: "gho_xxxxxxxxxxxxxxxxxxxx" } } },
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "GitHub authentication successful",
    schema: { example: { success: true, statusCode: 200, message: "GitHub login successful", data: { user: { id: "550e8400-e29b-41d4-a716-446655440000", email: "user@example.com", name: "John Doe", status: "active", email_verified: true }, tokens: { access_token: "eyJ...", refresh_token: "eyJ...", expires_in: 900, token_type: "Bearer" } } } },
  })
  @ApiBadRequestResponse({ description: "Validation error (missing/invalid token payload)" })
  @ApiUnauthorizedResponse({ description: "Invalid or expired GitHub access token" })
  @ApiForbiddenResponse({ description: "Account is not allowed to sign in" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async githubAuth(@Body() dto: GitHubAuthDto, @Req() req: { ip?: string; headers: Record<string, string | string[] | undefined> }) {
    const ua = req.headers["user-agent"];
    return this.githubAuthUseCase.execute(dto, {
      ip_address: req.ip,
      device_info: Array.isArray(ua) ? ua[0] : ua,
      device_id: dto.device_id,
      device_name: dto.device_name,
    });
  }

  // =====================================
  // APPLE OAUTH
  // =====================================

  @Public()
  @Post("apple")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Authenticate with Apple (identity token)",
    description: `
**Apple Sign-In Flow**

Authenticates or registers a user using an Apple identity token.

**Process:**
1. Validates request payload (\`id_token\` required; optional name fields on first sign-in)
2. Verifies the Apple identity token server-side
3. Extracts verified identity claims (subject/email when provided)
4. Finds or creates the user account (per auth rules)
5. Issues Onapulse access/refresh tokens and creates a session
6. Returns the user profile and token pair

**Apple-Specific Notes:**
- Apple may provide name only on the first authorization; send \`first_name\` / \`last_name\` when available
- Apple may return a private relay email; the verified token claim is used as provided
- Persist Apple-provided profile fields client-side on first login if needed for UX

**Security:**
- Identity token is verified server-side
- Session/device metadata may be recorded for security/audit
- No Apple secrets/tokens are exposed in responses

**Error Handling:**
- \`400\`: Validation error (missing/invalid payload)
- \`401\`: Invalid or expired Apple identity token
- \`403\`: Account exists but is not allowed to sign in
- \`500\`: Internal server error
    `,
  })
  @ApiBody({
    type: AppleAuthDto,
    examples: {
      firstLogin: { summary: "First Apple sign-in (name may be present)", value: { id_token: "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9...", first_name: "John", last_name: "Doe" } },
      returningLogin: { summary: "Returning Apple sign-in", value: { id_token: "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9..." } },
    },
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Apple authentication successful",
    schema: { example: { success: true, statusCode: 200, message: "Apple login successful", data: { user: { id: "550e8400-e29b-41d4-a716-446655440000", email: "user@privaterelay.appleid.com", name: "John Doe", status: "active", email_verified: true }, tokens: { access_token: "eyJ...", refresh_token: "eyJ...", expires_in: 900, token_type: "Bearer" } } } },
  })
  @ApiBadRequestResponse({ description: "Validation error (missing/invalid token payload)" })
  @ApiUnauthorizedResponse({ description: "Invalid or expired Apple identity token" })
  @ApiForbiddenResponse({ description: "Account is not allowed to sign in" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async appleAuth(@Body() dto: AppleAuthDto, @Req() req: { ip?: string; headers: Record<string, string | string[] | undefined> }) {
    const ua = req.headers["user-agent"];
    return this.appleAuthUseCase.execute(dto, {
      ip_address: req.ip,
      device_info: Array.isArray(ua) ? ua[0] : ua,
      device_id: dto.device_id,
      device_name: dto.device_name,
    });
  }

  // =====================================
  // TOKEN REFRESH
  // =====================================

  @Public()
  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Refresh access token",
    description: `
**Token Refresh Flow**

Exchanges a valid refresh token for a new token pair (per rotation policy).

**Process:**
1. Validates refresh token payload
2. Verifies token signature/expiry and session validity
3. Confirms the user/session is still allowed to authenticate
4. Issues a new access token (and rotates refresh token if enabled)
5. Returns the new token pair

**When to Use:**
- When a protected request fails with \`401\` because the access token expired
- After refresh succeeds, retry the original request once

**Recommended Client Flow:**
1. Request returns \`401\` (expired access token)
2. Call \`POST /auth/refresh\` with \`refresh_token\`
3. Store new tokens atomically
4. Retry original request

**Security:**
- Refresh tokens are validated against server-side session/auth state
- Revoked/rotated refresh tokens must be rejected
- Never log token values

**Error Handling:**
- \`400\`: Validation error (missing/invalid payload)
- \`401\`: Invalid, expired, or revoked refresh token
- \`500\`: Internal server error
    `,
  })
  @ApiBody({
    type: RefreshTokenDto,
    examples: { basic: { summary: "Refresh token exchange", value: { refresh_token: "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9..." } } },
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Token refreshed successfully",
    schema: { example: { success: true, statusCode: 200, message: "Token refreshed successfully", data: { tokens: { access_token: "eyJ...", refresh_token: "eyJ...", expires_in: 900, token_type: "Bearer" } }, timestamp: "2024-01-01T00:00:00.000Z" } },
  })
  @ApiBadRequestResponse({ description: "Validation error (missing/invalid payload)" })
  @ApiUnauthorizedResponse({ description: "Invalid, expired, or revoked refresh token" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async refresh(@Body() dto: RefreshTokenDto) {
    return this.refreshTokenUseCase.execute(dto);
  }

  // =====================================
  // LOGOUT
  // =====================================

  @Post("logout")
  @UseGuards(BearerTokenGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Logout and invalidate current session",
    description: `
**Logout Flow**

Invalidates the current authenticated session/token so it can no longer be used.

**Process:**
1. Authenticates the request via bearer access token
2. Resolves the current session/token context
3. Invalidates session/token server-side
4. Returns a success response

**Client Behavior:**
- Clear local access/refresh tokens after successful logout
- If a protected call returns \`401\`, clear local auth state

**Security:**
- Requires a valid access token
- Revoked sessions/tokens should fail subsequent authenticated requests
- Token values should never be logged

**Error Handling:**
- \`401\`: Missing, invalid, or expired access token
- \`500\`: Internal server error
    `,
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Logout successful",
    schema: { example: { success: true, statusCode: 200, message: "Logged out successfully", data: null, timestamp: "2024-01-01T00:00:00.000Z" } },
  })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async logout(@Req() req: { headers: Record<string, string | string[] | undefined> }) {
    const authHeader = req.headers.authorization;
    const raw = Array.isArray(authHeader) ? authHeader[0] : authHeader;
    const token = raw?.replace("Bearer ", "") || "";
    return this.logoutUseCase.execute({ access_token: token });
  }

  // =====================================
  // FORGOT PASSWORD
  // =====================================

  @Public()
  @Post("forgot-password")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Request a password reset OTP",
    description: `
**Forgot Password Flow (OTP)**

Starts a password reset by sending a one-time OTP to the user's email (if the account exists).

**Process:**
1. Validates email payload
2. Looks up the account by normalized email
3. If eligible, generates a time-limited OTP and reset reference
4. Sends the OTP via email
5. Returns a generic success response

**Response Behavior (Important):**
- Returns a generic success message to prevent email enumeration
- Unknown emails should not produce a distinct error response

**Frontend Flow:**
1. User submits email
2. Call this endpoint
3. Show generic confirmation message
4. Collect OTP + new password
5. Call \`POST /auth/reset-password\`

**Security:**
- OTP is time-limited and attempt-limited
- Prior unused reset OTPs may be invalidated when a new one is issued
- No account-existence leakage in normal responses

**Error Handling:**
- \`400\`: Validation error (invalid email)
- \`429\`: Too many requests (if rate limited)
- \`500\`: Internal server error
    `,
  })
  @ApiBody({
    type: ForgotPasswordDto,
    examples: { basic: { summary: "Request password reset OTP", value: { email: "user@example.com" } } },
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Generic success response (sent if account exists)",
    schema: { example: { success: true, statusCode: 200, message: "If an account exists with this email, you will receive a password reset code shortly.", data: { message: "If an account exists with this email, you will receive a password reset code shortly.", reference: "otp_password_reset_abc123", expires_in: 300 }, timestamp: "2024-01-01T00:00:00.000Z" } },
  })
  @ApiBadRequestResponse({ description: "Validation error (invalid email)" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    const useCaseDto: ForgotPasswordDto = { email: dto.email };
    return this.forgotPasswordUseCase.execute(useCaseDto);
  }

  // =====================================
  // RESET PASSWORD
  // =====================================

  @Public()
  @Post("reset-password")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Reset password with OTP",
    description: `
**Password Reset Completion Flow**

Completes password reset using the OTP reference/code sent to the user's email.

**Process:**
1. Validates payload (reference, OTP, email, new password)
2. Verifies OTP reference/code against the stored reset request
3. Checks OTP expiry and attempt limits
4. Hashes and stores the new password
5. Invalidates the used OTP (and may revoke sessions per security policy)
6. Returns success

**Request Notes:**
- \`reference\` comes from \`POST /auth/forgot-password\`
- \`otp\` is a 6-letter code (A-Z)
- \`new_password\` must satisfy password policy (min 8 chars)

**Frontend Flow:**
1. User requests reset OTP
2. User submits OTP + new password
3. Call this endpoint
4. On success, redirect to login

**Security:**
- OTPs are single-use and time-limited
- Passwords are hashed before storage
- Responses avoid exposing sensitive account details

**Error Handling:**
- \`400\`: Validation error or invalid/expired OTP
- \`404\`: OTP reference not found (if applicable)
- \`500\`: Internal server error
    `,
  })
  @ApiBody({
    type: ResetPasswordDto,
    examples: { basic: { summary: "Complete password reset", value: { reference: "otp_password_reset_abc123", otp: "ABCDEF", email: "user@example.com", new_password: "NewPassword123!" } } },
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Password reset successfully",
    schema: { example: { success: true, statusCode: 200, message: "Password reset successfully. Please login with your new password.", data: null, timestamp: "2024-01-01T00:00:00.000Z" } },
  })
  @ApiBadRequestResponse({ description: "Invalid/expired OTP or validation error" })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, description: "OTP reference not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async resetPassword(@Body() dto: ResetPasswordDto) {
    const useCaseDto: ResetPasswordDto = { ...dto };
    return this.resetPasswordUseCase.execute(useCaseDto);
  }

  // =====================================
  // CHANGE PASSWORD
  // =====================================

  @Post("change-password")
  @UseGuards(BearerTokenGuard)
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Change password (or set password for social account)",
    description: `
**Change / Set Password Flow**

Updates the authenticated user's password. Also supports first-time password setup for social-login accounts that do not yet have a local password.

**Process:**
1. Authenticates request via bearer access token
2. Validates new password payload
3. If a local password already exists, verifies \`current_password\`
4. If no local password exists (social-only account), allows setting one without \`current_password\`
5. Hashes and stores the new password
6. Returns success

**Request Rules:**
- \`current_password\` is required when a password already exists
- \`current_password\` may be omitted for social-only accounts setting a password for the first time
- \`new_password\` must satisfy password policy (min 8 chars)

**Security:**
- Requires a valid access token
- Current password is verified before change (when applicable)
- Passwords are never returned in responses

**Error Handling:**
- \`400\`: Validation error or current password missing/incorrect
- \`401\`: Missing or invalid access token
- \`500\`: Internal server error
    `,
  })
  @ApiBody({
    type: ChangePasswordDto,
    examples: {
      changeExisting: { summary: "Change existing password", value: { current_password: "CurrentPass123!", new_password: "NewPassword123!" } },
      setFirstPassword: { summary: "Set password for social-only account", value: { new_password: "NewPassword123!" } },
    },
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Password updated successfully",
    schema: { example: { success: true, statusCode: 200, message: "Password updated successfully", data: null, timestamp: "2024-01-01T00:00:00.000Z" } },
  })
  @ApiBadRequestResponse({ description: "Validation error or current password is incorrect/required" })
  @ApiUnauthorizedResponse({ description: "Missing or invalid access token" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async changePassword(
    @Body() dto: ChangePasswordDto,
    @HttpUserId() userId: string,
  ) {
    return this.changePasswordUseCase.execute({ userId, dto });
  }

  // =====================================
  // VERIFY EMAIL
  // =====================================

  @Public()
  @Post("verify-email")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Verify email address with OTP",
    description: `
**Email Verification Flow**

Verifies a user's email address using the OTP sent during registration or resend-verification.

**Process:**
1. Validates payload (reference, OTP, email)
2. Looks up the OTP verification request
3. Checks OTP expiry and attempt limits
4. Verifies the OTP code
5. Marks email as verified and activates the account (per auth flow)
6. Returns success

**Request Notes:**
- \`reference\` is returned by registration/resend-verification flow
- \`otp\` is a 6-letter code (A-Z)
- \`email\` must match the account the OTP was issued for

**Frontend Flow:**
1. User receives OTP after registration
2. User enters OTP on verification screen
3. Call this endpoint
4. Route to login/dashboard/onboarding on success

**Security:**
- OTPs are single-use, time-limited, and attempt-limited
- Request metadata (IP/user-agent) may be captured for audit/security

**Error Handling:**
- \`400\`: Invalid/expired OTP or validation error
- \`404\`: OTP reference not found
- \`500\`: Internal server error
    `,
  })
  @ApiBody({
    type: VerifyEmailDto,
    examples: { basic: { summary: "Verify email with OTP", value: { reference: "otp_email_verification_abc123", otp: "ABCDEF", email: "user@example.com" } } },
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Email verified successfully",
    schema: { example: { success: true, statusCode: 200, message: "Email verified successfully", data: null, timestamp: "2024-01-01T00:00:00.000Z" } },
  })
  @ApiBadRequestResponse({ description: "Invalid/expired OTP or validation error" })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, description: "OTP reference not found" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async verifyEmail(@Body() dto: VerifyEmailDto, @Req() req: { ip?: string; headers: Record<string, string | string[] | undefined> }) {
    const ua = req.headers["user-agent"];
    return this.verifyEmailUseCase.execute(dto, {
      ip_address: req.ip,
      device_info: Array.isArray(ua) ? ua[0] : ua,
    });
  }

  // =====================================
  // RESEND VERIFICATION
  // =====================================

  @Public()
  @Post("resend-verification")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Resend email verification OTP",
    description: `
**Resend Email Verification Flow**

Issues a new email verification OTP for an account that has not completed verification.

**Process:**
1. Validates email payload
2. Looks up the account by normalized email
3. If eligible, invalidates/rotates previous pending verification OTPs
4. Generates and sends a new verification OTP
5. Returns a generic/safe success response

**Response Behavior (Important):**
- Response is intentionally generic to avoid email/account enumeration
- May return success even when no email is sent (unknown/already-verified), depending on policy

**Frontend Flow:**
1. User clicks "Resend code"
2. Call this endpoint
3. Show confirmation and allow entry of the new OTP

**Security:**
- Rate limiting/throttling may be applied
- OTPs are time-limited and attempt-limited
- Previous pending OTPs should not remain valid after resend

**Error Handling:**
- \`400\`: Validation error (invalid email)
- \`429\`: Too many resend attempts (if rate limited)
- \`500\`: Internal server error
    `,
  })
  @ApiBody({
    type: ResendVerificationDto,
    examples: { basic: { summary: "Resend verification code", value: { email: "user@example.com" } } },
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Verification email resent if account is eligible",
    schema: { example: { success: true, statusCode: 200, message: "If an account exists with this email, a verification code has been sent.", data: null, timestamp: "2024-01-01T00:00:00.000Z" } },
  })
  @ApiBadRequestResponse({ description: "Validation error (invalid email)" })
  @ApiResponse({ status: HttpStatus.TOO_MANY_REQUESTS, description: "Too many resend attempts" })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  async resendVerification(@Body() dto: ResendVerificationDto) {
    return this.resendVerificationUseCase.execute(dto.email);
  }
}
