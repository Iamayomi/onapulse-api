import { Injectable } from "@nestjs/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { PasswordUtils } from "@/common/utils/password.utils";
import { JwtGenerationService } from "@/infrastructure/auth/jwt/jwt-generation.service";
import { SessionService } from "@/infrastructure/auth/session/session.service";
import { UserStatus } from "@/common";
import {
  ResponseBuilder,
  createUnauthenticatedError,
} from "@/common/responses";
import { canUserLogin, isAccountVerified } from "@/common";
import { ResendVerificationUseCase } from "./resend-verification.usecase";
import { LoginDto } from "@/presentation/auth/dto";
import { IApiResponse } from "@/common/interface/response.interface";
import { AuthMetadata } from "../interface/auth.interface";
import { LoginData } from "../interface/auth.interface";
import { EvaluateLoginSecurityUseCase } from "./evaluate-login-security.usecase";

/**
 * LoginUseCase
 * Authenticates user credentials and returns JWT tokens
 * Validates email/password, checks account status, creates session, and emits login event
 */
@Injectable()
export class LoginUseCase {
  private readonly logger = new StructuredLogger(LoginUseCase.name);

  constructor(
    private readonly userRepo: UserRepository,
    private readonly passwordUtils: PasswordUtils,
    private readonly jwtService: JwtGenerationService,
    private readonly sessionService: SessionService,
    private readonly resendVerification: ResendVerificationUseCase,
    private readonly evaluateLoginSecurity: EvaluateLoginSecurityUseCase,
  ) {}

  async execute(
    data: LoginDto,
    payload?: AuthMetadata,
  ): Promise<IApiResponse<LoginData>> {
    this.logger.entry('Executing LoginUseCase', { hasEmail: !!data.email });
    try {
      const { email, password } = data;
      const ip_address = payload?.ip_address;
      const device_info = payload?.device_info;
      const refreshExpiresIn = "30d";
      const sessionTtlSeconds = 30 * 24 * 60 * 60;

      const user = await this.userRepo.findByEmail(email);
      if (!user) {
        return ResponseBuilder.error(
          createUnauthenticatedError("Invalid email or password"),
        );
      }

      if (!canUserLogin(user.status)) {
        if (user.status === UserStatus.PENDING_VERIFICATION) {
          return this.verificationRequired(email);
        }
        return ResponseBuilder.error(
          createUnauthenticatedError(
            `Account is ${user.status}. Please contact support.`,
          ),
        );
      }

      if (!isAccountVerified(user)) {
        return this.verificationRequired(email);
      }

      if (!user.password_hash) {
        return ResponseBuilder.error(
          createUnauthenticatedError(
            "This account uses social login. Sign in with Google, or use 'Forgot password' to create a password.",
          ),
        );
      }

      const isPasswordValid = await this.passwordUtils.compare(
        password,
        user.password_hash,
      );

      if (!isPasswordValid) {
        return ResponseBuilder.error(
          createUnauthenticatedError("Invalid email or password"),
        );
      }

      // Update last login
      await this.userRepo.save(user.update({ last_login_at: new Date() }));

      const tokens = await this.jwtService.generateTokens(
        {
          id: user.id,
          email: user.email,
          roles: user.roles,
        },
        refreshExpiresIn,
      );

      const currentDeviceInfo = device_info || "unknown";
      const currentIp = ip_address || "unknown";

      // Evaluate new-device / new-location signals before persisting the session
      // so "known" reflects the user's prior history.
      const security = await this.evaluateLoginSecurity.execute({
        userId: user.id,
        email: user.email,
        ipAddress: currentIp,
        deviceInfo: currentDeviceInfo,
        deviceId: payload?.device_id,
        deviceName: payload?.device_name,
        method: "password",
      });

      const session = await this.sessionService.createSession({
        user_id: user.id,
        device_info: currentDeviceInfo,
        ip_address: currentIp,
        device_id: payload?.device_id,
        device_name: payload?.device_name,
        refresh_token: tokens.refresh_token,
        access_jti: tokens.access_jti,
        refresh_jti: tokens.refresh_jti,
        ttl_seconds: sessionTtlSeconds,
      });

      this.logger.info("User logged in successfully", {
        userId: user.id,
        email: user.email,
        isNewDevice: security.isNewDevice,
        isNewIp: security.isNewIp,
      });

      const userData = user.toJSON();

      return ResponseBuilder.success(
        {
          user: userData,
          tokens: {
            access_token: tokens.access_token,
            refresh_token: tokens.refresh_token,
            expires_in: tokens.expires_in,
            token_type: tokens.token_type,
          },
          session_id: session.session_id,
          temp_password: userData.tempPassword,
        },
        "Login successful",
      );
    } catch (error) {
      this.logger.error("Login failed", error);
      return ResponseBuilder.internalError("Login failed");
    }
  }

  /**
   * Initializes email verification for a not-yet-verified account: queues a
   * fresh OTP and returns its reference so the caller can redirect straight
   * into the verify-email flow without a separate resend round-trip.
   */
  private async verificationRequired(
    email: string,
  ): Promise<IApiResponse<LoginData>> {
    const resend = await this.resendVerification.execute(email);
    const reference = resend.data?.reference;

    return ResponseBuilder.error(
      createUnauthenticatedError(
        "Please verify your email address before signing in.",
      ),
      undefined,
      reference ? { reference } : undefined,
    );
  }
}
