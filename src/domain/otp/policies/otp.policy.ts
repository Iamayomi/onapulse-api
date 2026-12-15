import { Injectable } from "@nestjs/common";
import { StructuredLogger } from "@/common/logging/structured-logger";

@Injectable()
export class OtpPolicy {
  private readonly logger = new StructuredLogger(OtpPolicy.name);

  async canSendOtp(rateLimitOk: boolean): Promise<boolean> {
    try {
      if (!rateLimitOk) {
        this.logger.warn("Send OTP denied: rate limit exceeded");
        return false;
      }
      return true;
    } catch (error) {
      this.logger.error("OTP policy canSendOtp failed", error);
      return false;
    }
  }

  async canVerifyOtp(attemptsRemaining: number): Promise<boolean> {
    try {
      if (attemptsRemaining <= 0) {
        this.logger.warn("Verify OTP denied: no attempts remaining");
        return false;
      }
      return true;
    } catch (error) {
      this.logger.error("OTP policy canVerifyOtp failed", error);
      return false;
    }
  }
}
