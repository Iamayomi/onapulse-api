import { Injectable } from "@nestjs/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { OtpUtil } from "@/common/utils/otp.util";
import { OtpRepository } from "@/infrastructure/database/otp/otp.repository";
import {
  ResponseBuilder,
  createNotFoundError,
  createBadRequestError,
} from "@/common/responses";
import { OtpStatus } from "@/common";
import { IApiResponse } from "@/common/interface/response.interface";
import {
  VerifyOtpReferenceInput,
  VerifyOtpReferenceData,
} from "../interface/otp.interface";

/**
 * VerifyOtpReferenceUseCase
 * Verifies OTP using reference ID for password reset flow
 */
@Injectable()
export class VerifyOtpReferenceUseCase {
  private readonly logger = new StructuredLogger(
    VerifyOtpReferenceUseCase.name,
  );

  constructor(
    private readonly otpRepo: OtpRepository,
    private readonly otpUtil: OtpUtil,
  ) {}

  async execute(
    data: VerifyOtpReferenceInput,
  ): Promise<IApiResponse<VerifyOtpReferenceData>> {
    this.logger.entry('Executing VerifyOtpReferenceUseCase', { hasReference: !!data.reference });
    try {
      const { reference, code } = data;

      const otpEntity = await this.otpRepo.findByReference(reference);

      if (!otpEntity) {
        return ResponseBuilder.error(
          createNotFoundError("OTP", "reference", "OTP not found"),
        );
      }

      if (otpEntity.status !== OtpStatus.PENDING) {
        return ResponseBuilder.error(
          createBadRequestError(`OTP has already been ${otpEntity.status}`),
        );
      }

      if (otpEntity.isExpired()) {
        await this.otpRepo.markExpired(otpEntity);
        return ResponseBuilder.error(createBadRequestError("OTP has expired"));
      }

      if (!otpEntity.canAttempt()) {
        await this.otpRepo.markFailed(otpEntity);
        return ResponseBuilder.error(
          createBadRequestError("Maximum OTP attempts exceeded"),
        );
      }

      if (!this.otpUtil.verifyOtp(code, otpEntity.reference, otpEntity.code)) {
        const updated = otpEntity.incrementAttempts();
        await this.otpRepo.save(updated);
        return ResponseBuilder.error(
          createBadRequestError(
            `Invalid OTP. ${otpEntity.maxAttempts - otpEntity.attempts} attempts remaining`,
          ),
        );
      }

      const verified = otpEntity.markVerified();
      await this.otpRepo.markVerified(verified);

      this.logger.info("OTP reference verified successfully", {
        userId: otpEntity.userId,
        type: otpEntity.type,
      });

      return ResponseBuilder.success(
        { verified: true, userId: otpEntity.userId, type: otpEntity.type },
        "OTP verified successfully",
      );
    } catch (error) {
      this.logger.error("Verify OTP reference failed", error);
      return ResponseBuilder.internalError("Failed to verify OTP");
    }
  }
}
