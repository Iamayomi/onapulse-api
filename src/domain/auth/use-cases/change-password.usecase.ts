import { Injectable } from "@nestjs/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { PasswordUtils } from "@/common/utils/password.utils";
import { ResponseBuilder } from "@/common/responses";
import {
  createBadRequestError,
  createNotFoundError,
} from "@/common/responses/error.definition";
import { IApiResponse } from "@/common/interface/response.interface";
import { ChangePasswordDto } from "@/presentation/auth/dto";

/**
 * ChangePasswordUseCase
 * Updates the authenticated user's password. Requires the current password
 * when one already exists; for social (Google) accounts it sets a password
 * for the first time.
 */
@Injectable()
export class ChangePasswordUseCase {
  private readonly logger = new StructuredLogger(ChangePasswordUseCase.name);

  constructor(
    private readonly userRepo: UserRepository,
    private readonly passwordUtils: PasswordUtils,
  ) {}

  async execute(data: {
    userId: string;
    dto: ChangePasswordDto;
  }): Promise<IApiResponse<null>> {
    this.logger.entry('Executing ChangePasswordUseCase', { userId: data.userId });
    try {
      const { userId, dto } = data;

      const user = await this.userRepo.findByIdDomain(userId);
      if (!user) {
        return ResponseBuilder.error(createNotFoundError("User", "id"));
      }

      if (user.password_hash) {
        if (!dto.current_password) {
          return ResponseBuilder.error(
            createBadRequestError("Current password is required"),
          );
        }
        const isPasswordValid = await this.passwordUtils.compare(
          dto.current_password,
          user.password_hash,
        );
        if (!isPasswordValid) {
          return ResponseBuilder.error(
            createBadRequestError("Current password is incorrect"),
          );
        }
      }

      const passwordHash = await this.passwordUtils.hash(dto.new_password);
      await this.userRepo.save(user.update({ password_hash: passwordHash }));

      if (user.temp_password) {
        await this.userRepo.save(user.update({ temp_password: false }));
      }

      this.logger.info("Password changed", { userId: user.id });

      return ResponseBuilder.success(
        null,
        user.password_hash
          ? "Password updated successfully"
          : "Password set successfully. You can now sign in with your email and password.",
      );
    } catch (error) {
      this.logger.error("Change password failed", error);
      return ResponseBuilder.internalError("Failed to change password");
    }
  }
}
