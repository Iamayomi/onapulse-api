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
import { VerifyOtpInput, VerifyOtpData } from "../interface/otp.interface";

/**
 * VerifyOtpUseCase
 * Verifies OTP code against stored value, checks expiry
 */
@Injectable()
export class VerifyOtpUseCase {
  private readonly logger = new StructuredLogger(VerifyOtpUseCase.name);

  constructor(
    private readonly otpRepo: OtpRepository,
    private readonly otpUtil: OtpUtil,
  ) {}

  async execute(data: VerifyOtpInput): Promise<IApiResponse<VerifyOtpData>> {
    this.logger.entry('Executing VerifyOtpUseCase', { hasEmail: !!data.email });
    try {
      const { email, code } = data;

      // Find the latest pending OTP for this email
      const allPending = await (this.otpRepo as any).repository?.find({
        where: { email, status: OtpStatus.PENDING },
        order: { createdAt: "DESC" },
        take: 1,
      });

      if (!allPending || allPending.length === 0) {
        return ResponseBuilder.error(
          createNotFoundError(
            "OTP",
            "email",
            "No pending OTP found for this email",
          ),
        );
      }

      const otpRecord = allPending[0];

      if (otpRecord.isExpired?.() || new Date() > otpRecord.expiresAt) {
        await this.otpRepo.markExpired(otpRecord);
        return ResponseBuilder.error(createBadRequestError("OTP has expired"));
      }

      if (!this.otpUtil.verifyOtp(code, otpRecord.reference, otpRecord.code)) {
        const updated = otpRecord.incrementAttempts?.() || otpRecord;
        await this.otpRepo.save(updated);
        return ResponseBuilder.error(createBadRequestError("Invalid OTP code"));
      }

      const verified = otpRecord.markVerified?.() || otpRecord;
      await this.otpRepo.markVerified(verified);

      this.logger.info("OTP verified successfully", {
        email,
        type: otpRecord.type,
      });

      return ResponseBuilder.success(
        { verified: true, userId: otpRecord.userId, type: otpRecord.type },
        "OTP verified successfully",
      );
    } catch (error) {
      this.logger.error("Verify OTP failed", error);
      return ResponseBuilder.internalError("Failed to verify OTP");
    }
  }
}
