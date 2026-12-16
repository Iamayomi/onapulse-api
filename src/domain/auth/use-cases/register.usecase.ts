import { Injectable } from "@nestjs/common";
import { OtpType, UserRole, UserStatus } from "@/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { PasswordUtils } from "@/common/utils/password.utils";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { User } from "@/domain/user/entities/user.entity";
import { SendOtpToEmailUseCase } from "@/domain/otp/use-cases/send-otp-to-email.usecase";
import { ResponseBuilder, createBadRequestError, createConflictError } from "@/common/responses";
import { IApiResponse } from "@/common/interface/response.interface";
import { RegisterDto } from "@/presentation/auth/dto";
import { ResendVerificationData } from "../interface/auth.interface";

/**
 * RegisterUseCase
 * Creates a new local (email/password) user and sends an email-verification OTP.
 *
 * - New email: creates a PENDING_VERIFICATION user, then issues a verification OTP.
 * - Existing unverified email: re-issues a verification OTP (does not reveal account state beyond the OTP flow).
 * - Existing verified/active email: returns a conflict.
 */
@Injectable()
export class RegisterUseCase {
  private readonly logger = new StructuredLogger(RegisterUseCase.name);

  constructor(
    private readonly userRepo: UserRepository,
    private readonly passwordUtils: PasswordUtils,
    private readonly sendOtpToEmail: SendOtpToEmailUseCase,
  ) {}

  async execute(dto: RegisterDto): Promise<IApiResponse<ResendVerificationData | null>> {
    this.logger.entry('Executing RegisterUseCase', { method: 'password' });
    try {
      const email = dto.email.trim().toLowerCase();

      const existing = await this.userRepo.findByEmail(email);
      if (existing) {
        if (existing.email_verified) {
          return ResponseBuilder.error(
            createConflictError("An account with this email already exists"),
          );
        }

        // Account exists but is not verified yet: refresh the password (user may
        // have mistyped it before) and resend a verification code.
        const passwordHash = await this.passwordUtils.hash(dto.password);
        await this.userRepo.save(
          existing.update({ password_hash: passwordHash, status: UserStatus.PENDING_VERIFICATION }),
        );

        const otp = await this.sendOtpToEmail.execute({
          userId: existing.id,
          email,
          type: OtpType.EMAIL_VERIFICATION,
        });

        return ResponseBuilder.success(
          otp.data ? { reference: otp.data.reference } : null,
          "Verification code sent. Please check your email.",
          200,
        );
      }

      const passwordHash = await this.passwordUtils.hash(dto.password);

      const user = await this.userRepo.createDomain(
        User.create({
          email,
          password_hash: passwordHash,
          roles: [UserRole.USER],
          email_verified: false,
          phone_verified: false,
          status: UserStatus.PENDING_VERIFICATION,
          temp_password: false,
          avatar_url: null,
        } as any),
      );

      const otp = await this.sendOtpToEmail.execute({
        userId: user.id,
        email,
        type: OtpType.EMAIL_VERIFICATION,
      });

      this.logger.info("User registered (pending verification)", {
        userId: user.id,
        email,
      });

      return ResponseBuilder.success(
        otp.data ? { reference: otp.data.reference } : null,
        "Registration successful. Please verify your email.",
        201,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message.toLowerCase().includes("password")) {
        return ResponseBuilder.error(createBadRequestError(message));
      }
      this.logger.error("Registration failed", error);
      return ResponseBuilder.internalError("Registration failed");
    }
  }
}
