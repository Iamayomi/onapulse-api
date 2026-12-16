import { Injectable } from "@nestjs/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import {
  ResponseBuilder,
  createNotFoundError,
  createConflictError,
} from "@/common/responses";
import { IApiResponse } from "@/common/interface/response.interface";
import { UpdateUserAdminDto } from "@/presentation/user/dto/user.dto";
import { UserData, UserProps } from "../interface/user.interface";

@Injectable()
export class UpdateUserUseCase {
  private readonly logger = new StructuredLogger(UpdateUserUseCase.name);

  constructor(private readonly userRepo: UserRepository) {}

  async execute(
    data: UpdateUserAdminDto,
  ): Promise<IApiResponse<{ user: UserData }>> {
    this.logger.entry('Executing UpdateUserUseCase', { userId: data.id });
    try {
      const user = await this.userRepo.findByIdDomain(data.id ?? "");
      if (!user) {
        return ResponseBuilder.error(createNotFoundError("User", "id"));
      }

      if (data.email !== undefined && data.email !== user.email) {
        const taken = await this.userRepo.existsByEmail(data.email);
        if (taken) {
          return ResponseBuilder.error(
            createConflictError(
              "An account with this email already exists",
              "email",
            ),
          );
        }
      }

      const patch: Partial<UserProps> = {};
      if (data.email !== undefined) patch.email = data.email;
      if (data.roles !== undefined) patch.roles = data.roles;
      if (data.status !== undefined) patch.status = data.status;
      if (data.emailVerified !== undefined)
        patch.email_verified = data.emailVerified;
      if (data.phoneVerified !== undefined)
        patch.phone_verified = data.phoneVerified;
      if (data.tempPassword !== undefined)
        patch.temp_password = data.tempPassword;
      if (data.lastLoginAt !== undefined)
        patch.last_login_at = new Date(data.lastLoginAt);

      if (Object.keys(patch).length === 0) {
        return ResponseBuilder.error("Nothing to update");
      }

      const updated = await this.userRepo.save(user.update(patch));

      this.logger.info("User updated", {
        userId: data.id,
        fields: Object.keys(patch),
      });

      return ResponseBuilder.success(
        { user: updated.toJSON() },
        "User updated successfully",
      );
    } catch (error) {
      this.logger.error("Update user failed", error);
      return ResponseBuilder.internalError("Failed to update user");
    }
  }
}
