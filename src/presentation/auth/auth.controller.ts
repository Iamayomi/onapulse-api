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

    Authenticates user with email and password, returns JWT tokens.

    **Process:**
    1. Validates email format and password presence
    2. Looks up user by email
    3. Verifies password hash
    4. Checks account status (active, pending verification, suspended)
    5. Generates access + refresh tokens
    6. Creates session with device tracking
    7. Returns user data and tokens

    **Token Usage:**
    - \`access_token\`: Include in \`Authorization: Bearer <token>\` header
    - \`refresh_token\`: Use to obtain new access token when expired

    **Account Status Handling:**
    - \`pending_verification\`: Login allowed, but email verification required
    - \`active\`: Full access
    - \`suspended\`: Login blocked
    - \`inactive\`: Login blocked

    **Security:**
    - Failed login attempts are logged
    - Session tracks device info and IP address
    - Tokens are blacklisted on logout

    **Error Handling:**
    - \`400\`: Validation errors
    - \`401\`: Invalid credentials
    - \`403\`: Account suspended or locked
    - \`500\`: Internal server error
    `,
  })
  @ApiBody({ type: LoginDto })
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
            id: "uuid",
            email: "user@example.com",
            roles: ["user"],
            status: UserStatus.ACTIVE,
            email_verified: true,
            phone_verified: false,
          },
          tokens: {
            access_token: "eyJ...",
            refresh_token: "eyJ...",
            expires_in: 86400,
            token_type: "Bearer",
          },
          session_id: "sess_...",
        },
      },
    },
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: "Invalid email or password",
  })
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
    summary: "Register a new user",
    description: `
    **Email/password registration**

    Creates a local account (status = pending_verification) and sends a 6-letter
    email verification code.

    - If the email is new: creates the user and returns an OTP reference.
    - If the email exists but is not verified: re-sends a verification code.
    - If the email is already verified: returns a conflict.
    `,
  })
  @ApiBody({ type: RegisterDto })
  @ApiResponse({ status: HttpStatus.CREATED, description: "Registration successful, verification code sent" })
  @ApiResponse({ status: HttpStatus.CONFLICT, description: "Email already registered" })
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
    summary: "Login or sign up with Google",
    description: `
    **Google OAuth Flow (login + auto-signup)**

    Authenticates a user via a Google ID token. Identity is keyed by Google's
    stable subject (\`sub\`), not by email.

    **Process:**
    1. Frontend obtains a Google ID token
    2. Backend verifies the token server-side and reads \`sub\` + verified email
    3. If a Google identity is already linked (by \`sub\`) -> sign in
    4. Else if a local account exists for the verified email -> link identity and sign in
    5. Else (verified email, no account) -> auto-create the account and sign in

    **Safety:** an unverified Google email is never trusted for linking or signup.
    `,
  })
  @ApiBody({ type: GoogleAuthDto })
  @ApiResponse({ status: HttpStatus.OK, description: "Google authentication successful" })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, description: "Invalid/unverified Google token" })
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
    summary: "Login or sign up with GitHub",
    description: `
    **GitHub OAuth Flow (login + auto-signup)**

    Authenticates a user via a GitHub OAuth authorization code. Identity is keyed
    by GitHub's stable user id, not by email.

    **Process:**
    1. Frontend completes GitHub OAuth and sends the \`code\`
    2. Backend exchanges the code, fetches the GitHub user + verified emails
    3. If a GitHub identity is already linked (by subject) -> sign in
    4. Else if a local account exists for the verified email -> link identity and sign in
    5. Else (verified email, no account) -> auto-create the account and sign in

    **Safety:** an unverified GitHub email is never trusted for linking or signup.
    `,
  })
  @ApiBody({ type: GitHubAuthDto })
  @ApiResponse({ status: HttpStatus.OK, description: "GitHub authentication successful" })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, description: "Invalid GitHub authorization" })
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
    summary: "Login or sign up with Apple",
    description: `
    **Apple Sign In (login + auto-signup)**

    Authenticates a user via a Sign in with Apple identity token. Identity is keyed
    by Apple's stable subject (\`sub\`), not by email (Apple may relay/private-email
    and only provides email on first consent).

    **Process:**
    1. Client completes Sign in with Apple and sends the \`id_token\`
    2. Backend verifies the token (Apple JWKS, iss/aud) and reads \`sub\` + verified email
    3. If an Apple identity is already linked (by \`sub\`) -> sign in
    4. Else if a local account exists for the verified email -> link identity and sign in
    5. Else (verified email, no account) -> auto-create the account and sign in

    **Safety:** an unverified Apple email is never trusted for linking or signup.
    `,
  })
  @ApiBody({ type: AppleAuthDto })
  @ApiResponse({ status: HttpStatus.OK, description: "Apple authentication successful" })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, description: "Invalid Apple token" })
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

    Exchange a valid refresh token for new access + refresh tokens.

    **Process:**
    1. Validates refresh token signature and expiry
    2. Blacklists the old refresh token (one-time use)
    3. Generates new access + refresh token pair
    4. Updates session mapping

    **Security:**
    - Refresh tokens are single-use (old token is blacklisted)
    - New refresh token issued with each refresh
    - Session remains active

    **Frontend Usage:**
    1. Call this endpoint when \`access_token\` expires (401 response)
    2. Store new tokens securely
    3. Retry the original failed request

    **Error Handling:**
    - \`400\`: Validation errors
    - \`401\`: Invalid or expired refresh token
    - \`500\`: Internal server error
    `,
  })
  @ApiBody({ type: RefreshTokenDto })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Token refreshed successfully",
    schema: {
      example: {
        success: true,
        statusCode: 200,
        message: "Token refreshed successfully",
        data: {
          tokens: {
            access_token: "eyJ...",
            refresh_token: "eyJ...",
            expires_in: 86400,
            token_type: "Bearer",
          },
        },
      },
    },
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: "Invalid or expired refresh token",
  })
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
    summary: "Logout and invalidate tokens",
    description: `
    **Logout Flow**

    Invalidates current session and blacklists access token.

    **Process:**
    1. Validates access token
    2. Blacklists token (prevents reuse)
    3. Invalidates session
    4. Returns success

    **Security:**
    - Access token is blacklisted until expiry
    - Session is immediately invalidated
    - Refresh token for this session is also invalidated

    **Frontend Usage:**
    1. Clear stored tokens from local storage/secure storage
    2. Redirect to login screen
    3. Optionally call this endpoint for server-side invalidation

    **Error Handling:**
    - \`401\`: Invalid or missing token
    - \`500\`: Internal server error (but logout still succeeds)
    `,
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Logged out successfully",
    schema: {
      example: {
        success: true,
        statusCode: 200,
        message: "Logged out successfully",
        data: null,
      },
    },
  })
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
    summary: "Request password reset OTP",
    description: `
    **Forgot Password Flow**

    Sends a password reset OTP to the user's email.

    **Process:**
    1. Validates email format
    2. Checks if user exists (but doesn't reveal this)
    3. Invalidates any existing pending reset OTPs
    4. Generates new 6-digit OTP
    5. Stores OTP with 10-minute expiry
    6. Returns reference for reset password endpoint

    **Security:**
    - Always returns success (prevents email enumeration)
    - If email doesn't exist, no OTP is sent but response is same
    - Previous OTPs are invalidated when new one is generated

    **Development/Staging:**
    - OTP_FIXED_CODE may optionally set a fixed six-digit code for local development
    - OTP is included in response for debugging

    **Production:**
    - OTP is randomly generated 6-digit code
    - OTP is sent via email service
    - OTP is NOT included in response

    **Frontend Flow:**
    1. User enters email
    2. Call this endpoint
    3. Show "Check your email" message
    4. Navigate to OTP entry screen
    5. Use \`reference\` for reset password API call

    **Error Handling:**
    - \`400\`: Invalid email format
    - \`500\`: Internal server error
    `,
  })
  @ApiBody({ type: ForgotPasswordDto })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Password reset OTP sent (or would be sent)",
    schema: {
      example: {
        success: true,
        statusCode: 200,
        message: "If the email exists, a password reset OTP has been sent",
        data: {
          reference: "otp_password_reset_...",
        },
      },
    },
  })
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
    **Reset Password Flow**

    Resets user password using the OTP received via email.

    **Process:**
    1. Validates OTP reference and code
    2. Checks OTP expiry and attempt limits
    3. Verifies OTP code matches
    4. Hashes new password
    5. Updates user password
    6. Invalidates all user sessions (force re-login)
    7. Returns success

    **Security:**
    - OTP expires after 10 minutes
    - Maximum 3 attempts per OTP
    - All sessions are invalidated after password reset
    - User must login again on all devices

    **Frontend Flow:**
    1. User receives OTP via email
    2. User enters OTP and new password
    3. Call this endpoint with \`reference\`, \`otp\`, \`email\`, \`new_password\`
    4. Show success message
    5. Navigate to login screen

    **Error Handling:**
    - \`400\`: Invalid/expired OTP, password validation errors
    - \`404\`: OTP reference not found
    - \`500\`: Internal server error
    `,
  })
  @ApiBody({ type: ResetPasswordDto })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Password reset successfully",
    schema: {
      example: {
        success: true,
        statusCode: 200,
        message:
          "Password reset successfully. Please login with your new password.",
        data: null,
      },
    },
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: "Invalid or expired OTP",
  })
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
    summary: "Change or set password",
    description: `
    **Change / Set Password Flow**

    Updates the authenticated user's password.

    **Process:**
    1. If the account already has a password, \`current_password\` is required and verified
    2. If the account was created via Google (no password yet), \`current_password\` is omitted
       and a password is set so the user can also sign in with email and password
    3. Hashes and stores the new password

    **Security:**
    - Requires a valid access token
    - Current password must match when one already exists
    `,
  })
  @ApiBody({ type: ChangePasswordDto })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Password updated successfully",
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: "Current password is incorrect or required",
  })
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
    summary: "Verify email with OTP",
    description: `
    **Email Verification Flow**

    Verifies user email address using the OTP sent during registration.

    **Process:**
    1. Validates OTP reference and code
    2. Checks OTP expiry and attempt limits
    3. Verifies OTP code matches
    4. Updates user email verification status
    5. Activates user account
    6. Returns success

    **Account Activation:**
    - User status changes from \`pending_verification\` to \`active\`
    - \`email_verified\` set to \`true\`
    - User can now access all features

    **Frontend Flow:**
    1. User receives OTP via email after registration
    2. User enters OTP on verification screen
    3. Call this endpoint with \`reference\`, \`otp\`, \`email\`
    4. Show success message
    5. Navigate to dashboard

    **Error Handling:**
    - \`400\`: Invalid/expired OTP
    - \`404\`: OTP reference not found
    - \`500\`: Internal server error
    `,
  })
  @ApiBody({ type: VerifyEmailDto })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Email verified successfully",
    schema: {
      example: {
        success: true,
        statusCode: 200,
        message: "Email verified successfully",
        data: null,
      },
    },
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: "Invalid or expired OTP",
  })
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
    description:
      "Resends the email verification OTP to the user's email address. Invalidates any existing pending verification OTPs and generates a new one. Always returns success to prevent email enumeration.",
  })
  @ApiBody({ type: ResendVerificationDto })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Verification email resent if email exists",
  })
  async resendVerification(@Body() dto: ResendVerificationDto) {
    return this.resendVerificationUseCase.execute(dto.email);
  }
}
