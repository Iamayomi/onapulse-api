import { Injectable } from "@nestjs/common";
import { OtpType } from "@/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { OtpRepository } from "@/infrastructure/database/otp/otp.repository";
import { OtpUtil } from "@/common/utils/otp.util";
import { Otp } from "@/domain/otp/entities/otp.entity";
import { ResponseBuilder } from "@/common/responses";
import { IApiResponse } from "@/common/interface/response.interface";
import { ResendVerificationData } from "../interface/auth.interface";

/**
 * ResendVerificationUseCase
 * Resends email verification OTP to the user
 * Invalidates existing pending OTPs, generates new OTP, and queues verification email
 */
@Injectable()
export class ResendVerificationUseCase {
  private readonly logger = new StructuredLogger(
    ResendVerificationUseCase.name,
  );

  constructor(
    private readonly userRepo: UserRepository,
    private readonly otpRepo: OtpRepository,
    private readonly otpUtil: OtpUtil,
  ) {}

  async execute(email: string): Promise<IApiResponse<ResendVerificationData>> {
    this.logger.entry('Executing ResendVerificationUseCase', { channel: 'email' });
    try {
      const user = await this.userRepo.findByEmail(email);

      // Always return success to prevent email enumeration
      if (!user) {
        return ResponseBuilder.success(
          null,
          "If the email exists, a verification email has been sent",
        );
      }

      // Don't resend if already verified
      if (user.email_verified) {
        return ResponseBuilder.success(null, "Email is already verified");
      }

      // Invalidate existing pending verification OTPs
      await this.otpRepo.invalidatePendingOtps(
        user.id,
        OtpType.EMAIL_VERIFICATION,
      );

      const code = this.otpUtil.generate6DigitOtp();
      const reference = this.otpUtil.generateOtpReference(
        email,
        OtpType.EMAIL_VERIFICATION,
      );
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

      const hashedCode = this.otpUtil.hashOtp(code, reference);

      const otpEntity = Otp.create({
        reference,
        code: hashedCode,
        user_id: user.id,
        email,
        type: OtpType.EMAIL_VERIFICATION,
        expires_at: expiresAt,
      });

      const otpProps = otpEntity.snapshot();
      await this.otpRepo.create({
        reference: otpProps.reference,
        code: otpProps.code,
        user_id: otpProps.user_id,
        email: otpProps.email,
        type: otpProps.type,
        status: otpProps.status,
        attempts: otpProps.attempts,
        max_attempts: otpProps.max_attempts,
        expires_at: otpProps.expires_at,
      });

      this.logger.info("Verification email resent", {
        userId: user.id,
        email,
      });

      return ResponseBuilder.success(
        { reference },
        "If the email exists, a verification email has been sent",
      );
    } catch (error) {
      this.logger.error("Resend verification failed", error);
      return ResponseBuilder.internalError(
        "Failed to resend verification email",
      );
    }
  }
}
