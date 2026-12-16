import { Injectable } from "@nestjs/common";
import { OtpType, OtpStatus } from "@/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { OtpUtil } from "@/common/utils/otp.util";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { OtpRepository } from "@/infrastructure/database/otp/otp.repository";
import { PasswordUtils } from "@/common/utils/password.utils";
import { SessionService } from "@/infrastructure/auth/session/session.service";
import { ResponseBuilder, createBadRequestError } from "@/common/responses";
import { ResetPasswordDto } from "@/presentation/auth/dto";
import { IApiResponse } from "@/common/interface/response.interface";

/**
 * ResetPasswordUseCase
 * Resets user password using verified OTP reference
 * Validates OTP, hashes new password, invalidates all user sessions, emits password reset event
 */
@Injectable()
export class ResetPasswordUseCase {
  private readonly logger = new StructuredLogger(ResetPasswordUseCase.name);

  constructor(
    private readonly userRepo: UserRepository,
    private readonly otpRepo: OtpRepository,
    private readonly otpUtil: OtpUtil,
    private readonly passwordUtils: PasswordUtils,
    private readonly sessionService: SessionService,
  ) {}

  async execute(payload: ResetPasswordDto): Promise<IApiResponse<null>> {
    this.logger.entry('Executing ResetPasswordUseCase', { hasReference: !!payload.reference });
    try {
      const { reference, otp, email, new_password } = payload;

      const otpEntity = await this.otpRepo.findByReference(reference);
      if (!otpEntity) {
        return ResponseBuilder.error(
          createBadRequestError("Invalid or expired reset link"),
        );
      }

      if (
        otpEntity.email !== email ||
        otpEntity.type !== OtpType.PASSWORD_RESET
      ) {
        return ResponseBuilder.error(
          createBadRequestError("Invalid reset request"),
        );
      }

      if (otpEntity.status !== OtpStatus.PENDING) {
        return ResponseBuilder.error(
          createBadRequestError("Reset link has already been used"),
        );
      }

      if (otpEntity.isExpired()) {
        await this.otpRepo.markExpired(otpEntity);
        return ResponseBuilder.error(
          createBadRequestError("Reset link has expired"),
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

      // Update password
      const user = await this.userRepo.findByIdDomain(otpEntity.userId);
      if (!user) {
        return ResponseBuilder.error(createBadRequestError("User not found"));
      }

      const passwordHash = await this.passwordUtils.hash(new_password);
      await this.userRepo.save(user.update({ password_hash: passwordHash }));

      // Invalidate all user sessions
      await this.sessionService.invalidateAllUserSessions(user.id);

      // Emit event

      this.logger.info("Password reset successfully", { userId: user.id });

      return ResponseBuilder.success(
        null,
        "Password reset successfully. Please login with your new password.",
      );
    } catch (error) {
      this.logger.error("Reset password failed", error);
      return ResponseBuilder.internalError("Failed to reset password");
    }
  }
}
