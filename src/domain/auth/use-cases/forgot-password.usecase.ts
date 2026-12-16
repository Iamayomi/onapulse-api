import { Injectable } from "@nestjs/common";
import { OtpType } from "@/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { OtpRepository } from "@/infrastructure/database/otp/otp.repository";
import { OtpUtil } from "@/common/utils/otp.util";
import { Otp } from "@/domain/otp/entities/otp.entity";
import { ResponseBuilder } from "@/common/responses";
import { ForgotPasswordDto } from "@/presentation/auth/dto";
import { IApiResponse } from "@/common/interface/response.interface";
import { ForgotPasswordData } from "../interface/auth.interface";

/**
 * ForgotPasswordUseCase
 * Initiates password reset flow by sending OTP to email
 * Invalidates existing reset OTPs, generates new OTP, and returns reference for reset step
 */
@Injectable()
export class ForgotPasswordUseCase {
  private readonly logger = new StructuredLogger(ForgotPasswordUseCase.name);

  constructor(
    private readonly userRepo: UserRepository,
    private readonly otpRepo: OtpRepository,
    private readonly otpUtil: OtpUtil,
  ) {}

  async execute(
    dto: ForgotPasswordDto,
  ): Promise<IApiResponse<ForgotPasswordData>> {
    this.logger.entry('Executing ForgotPasswordUseCase', { channel: 'email' });
    try {
      const { email } = dto;
      const user = await this.userRepo.findByEmail(email);

      // Always return success to prevent email enumeration
      if (!user) {
        return ResponseBuilder.success(
          null,
          "If the email exists, a password reset OTP has been sent",
        );
      }

      // Invalidate existing pending password reset OTPs
      await this.otpRepo.invalidatePendingOtps(user.id, OtpType.PASSWORD_RESET);

      const code = this.otpUtil.generate6DigitOtp();
      const reference = this.otpUtil.generateOtpReference(
        email,
        OtpType.PASSWORD_RESET,
      );
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

      const hashedCode = this.otpUtil.hashOtp(code, reference);

      const otpEntity = Otp.create({
        reference,
        code: hashedCode,
        user_id: user.id,
        email,
        type: OtpType.PASSWORD_RESET,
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

      // Emit event

      this.logger.info("Password reset OTP generated", {
        userId: user.id,
        email,
      });

      return ResponseBuilder.success(
        { reference },
        "If the email exists, a password reset OTP has been sent",
      );
    } catch (error) {
      this.logger.error("Forgot password failed", error);
      return ResponseBuilder.internalError("Failed to process request");
    }
  }
}
