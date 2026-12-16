import { Injectable } from "@nestjs/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { OtpUtil } from "@/common/utils/otp.util";
import { OtpRepository } from "@/infrastructure/database/otp/otp.repository";
import { Otp } from "../entities/otp.entity";
import { ResponseBuilder } from "@/common/responses";
import { IApiResponse } from "@/common/interface/response.interface";
import { StoreOtpInput, StoreOtpData } from "../interface/otp.interface";

/**
 * StoreOtpUseCase
 * Stores a new OTP code for email verification
 */
@Injectable()
export class StoreOtpUseCase {
  private readonly logger = new StructuredLogger(StoreOtpUseCase.name);

  constructor(
    private readonly otpRepo: OtpRepository,
    private readonly otpUtil: OtpUtil,
  ) {}

  async execute(data: StoreOtpInput): Promise<IApiResponse<StoreOtpData>> {
    this.logger.entry('Executing StoreOtpUseCase', { type: data.type, userId: data.userId });
    try {
      const { userId, email, type } = data;

      const code = this.otpUtil.generate6DigitOtp();
      const reference = this.otpUtil.generateOtpReference(
        email,
        type.toUpperCase() as any,
      );
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

      const hashedCode = this.otpUtil.hashOtp(code, reference);

      const otpEntity = Otp.create({
        reference,
        code: hashedCode,
        user_id: userId,
        email,
        type,
        expires_at: expiresAt,
      });

      const otpProps = otpEntity.snapshot();
      const savedEntity = await this.otpRepo.create({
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
      const saved = this.otpRepo.toDomain(savedEntity);

      this.logger.info("OTP stored successfully", {
        userId,
        type,
        reference: saved.reference,
      });

      return ResponseBuilder.success(
        {
          id: saved.id,
          reference: saved.reference,
          code,
          expiresAt: saved.expiresAt,
        },
        "OTP stored successfully",
        201,
      );
    } catch (error) {
      this.logger.error("Store OTP failed", error);
      return ResponseBuilder.internalError("Failed to store OTP");
    }
  }
}
