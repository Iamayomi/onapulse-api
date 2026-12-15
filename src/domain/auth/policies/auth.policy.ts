import { Injectable } from "@nestjs/common";
import { StructuredLogger } from "@/common/logging/structured-logger";

@Injectable()
export class AuthPolicy {
  private readonly logger = new StructuredLogger(AuthPolicy.name);

  async canRegister(emailVerified: boolean): Promise<boolean> {
    try {
      if (!emailVerified) {
        this.logger.warn("Registration denied: email not verified");
        return false;
      }
      return true;
    } catch (error) {
      this.logger.error("Auth policy canRegister failed", error);
      return false;
    }
  }

  async canLogin(
    accountActive: boolean,
    emailVerified: boolean,
  ): Promise<boolean> {
    try {
      if (!accountActive) {
        this.logger.warn("Login denied: account not active");
        return false;
      }
      if (!emailVerified) {
        this.logger.warn("Login denied: email not verified");
        return false;
      }
      return true;
    } catch (error) {
      this.logger.error("Auth policy canLogin failed", error);
      return false;
    }
  }

  async canRefreshToken(sessionActive: boolean): Promise<boolean> {
    try {
      if (!sessionActive) {
        this.logger.warn("Token refresh denied: session not active");
        return false;
      }
      return true;
    } catch (error) {
      this.logger.error("Auth policy canRefreshToken failed", error);
      return false;
    }
  }
}
