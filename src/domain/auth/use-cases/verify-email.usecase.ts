import { Injectable } from "@nestjs/common";
import { OtpType, OtpStatus, UserStatus } from "@/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { OtpUtil } from "@/common/utils/otp.util";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { OtpRepository } from "@/infrastructure/database/otp/otp.repository";
import { JwtGenerationService } from "@/infrastructure/auth/jwt/jwt-generation.service";
import { SessionService } from "@/infrastructure/auth/session/session.service";
import { ResponseBuilder, createBadRequestError } from "@/common/responses";
import { VerifyEmailDto } from "@/presentation/auth/dto";
import { IApiResponse } from "@/common/interface/response.interface";
import { AuthMetadata, VerifyEmailData } from "../interface/auth.interface";
import { EvaluateLoginSecurityUseCase } from "./evaluate-login-security.usecase";

/**
 * VerifyEmailUseCase
 * Verifies user email using OTP code, marks email as verified
 * Validates OTP reference/code/email match, updates user status to active
 */
@Injectable()
export class VerifyEmailUseCase {
  private readonly logger = new StructuredLogger(VerifyEmailUseCase.name);

  constructor(
    private readonly userRepo: UserRepository,
    private readonly otpRepo: OtpRepository,
    private readonly otpUtil: OtpUtil,
    private readonly jwtService: JwtGenerationService,
    private readonly sessionService: SessionService,
    private readonly evaluateLoginSecurity: EvaluateLoginSecurityUseCase,
  ) {}

  async execute(
    payload: VerifyEmailDto,
    metadata?: AuthMetadata,
  ): Promise<IApiResponse<VerifyEmailData>> {
    this.logger.entry('Executing VerifyEmailUseCase', { hasReference: !!payload.reference });
    try {
      const { reference, otp, email } = payload;

      const otpEntity = await this.otpRepo.findByReference(reference);
      if (!otpEntity) {
        return ResponseBuilder.error(
          createBadRequestError("Invalid or expired verification link"),
        );
      }

      if (
        otpEntity.email !== email ||
        otpEntity.type !== OtpType.EMAIL_VERIFICATION
      ) {
        return ResponseBuilder.error(
          createBadRequestError("Invalid verification request"),
        );
      }

      if (otpEntity.status !== OtpStatus.PENDING) {
        return ResponseBuilder.error(
          createBadRequestError("Email already verified"),
        );
      }

      if (otpEntity.isExpired()) {
        await this.otpRepo.markExpired(otpEntity);
        return ResponseBuilder.error(
          createBadRequestError("Verification link has expired"),
        );
      }

      if (otpEntity.attempts >= otpEntity.maxAttempts) {
        return ResponseBuilder.error(
          createBadRequestError("Too many attempts. Please request a new OTP."),
        );
      }

      if (!this.otpUtil.verifyOtp(otp, otpEntity.reference, otpEntity.code)) {
        const updated = otpEntity.incrementAttempts();
        await this.otpRepo.save(updated);
        return ResponseBuilder.error(createBadRequestError("Invalid OTP"));
      }

      // Mark OTP as verified
      const verified = otpEntity.markVerified();
      await this.otpRepo.markVerified(verified);

      // Update user email verification status
      const user = await this.userRepo.findByIdDomain(otpEntity.userId);
      if (!user) {
        return ResponseBuilder.error(createBadRequestError("User not found"));
      }

      await this.userRepo.save(
        user.update({
          email_verified: true,
          status: UserStatus.ACTIVE,
        }),
      );

      // Generate tokens and create session (sign the user in)
      const tokens = await this.jwtService.generateTokens({
        id: user.id,
        email: user.email,
        roles: user.roles,
      });

      const deviceInfo = metadata?.device_info || "email-verification";
      const ipAddress = metadata?.ip_address || "unknown";

      await this.evaluateLoginSecurity.execute({
        userId: user.id,
        email: user.email,
        ipAddress,
        deviceInfo,
        deviceId: metadata?.device_id,
        deviceName: metadata?.device_name,
        method: "email_verification",
      });

      const session = await this.sessionService.createSession({
        user_id: user.id,
        device_info: deviceInfo,
        ip_address: ipAddress,
        device_id: metadata?.device_id,
        device_name: metadata?.device_name,
        refresh_token: tokens.refresh_token,
        access_jti: tokens.access_jti,
        refresh_jti: tokens.refresh_jti,
      });

      this.logger.info("Email verified and user signed in", {
        userId: user.id,
      });

      return ResponseBuilder.success(
        {
          user: user.toJSON(),
          tokens: {
            access_token: tokens.access_token,
            refresh_token: tokens.refresh_token,
            expires_in: tokens.expires_in,
            token_type: tokens.token_type,
          },
          session_id: session.session_id,
        },
        "Email verified successfully",
      );
    } catch (error) {
      this.logger.error("Verify email failed", error);
      return ResponseBuilder.internalError("Failed to verify email");
    }
  }
}
