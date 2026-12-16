import { Injectable } from "@nestjs/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { ResponseBuilder, createNotFoundError } from "@/common/responses";
import { IApiResponse } from "@/common/interface/response.interface";
import { GetUserData } from "../interface/user.interface";

/**
 * RestoreUserUseCase
 * Restores a soft-deleted user account (admin only).
 */
@Injectable()
export class RestoreUserUseCase {
  private readonly logger = new StructuredLogger(RestoreUserUseCase.name);

  constructor(private readonly userRepo: UserRepository) {}

  async execute(data: { userId: string }): Promise<IApiResponse<GetUserData>> {
    this.logger.entry('Executing RestoreUserUseCase', { userId: data?.userId });
    try {
      const user = await this.userRepo.findByIdDomainWithDeleted(data.userId);
      if (!user) {
        return ResponseBuilder.error(createNotFoundError("User", "id"));
      }

      await this.userRepo.restoreDomain(data.userId);

      const restored = await this.userRepo.findByIdDomain(data.userId);
      if (!restored) {
        return ResponseBuilder.error(createNotFoundError("User", "id"));
      }

      this.logger.info("User restored", { userId: data.userId });

      return ResponseBuilder.success(
        { user: restored.toJSON() },
        "User restored successfully",
      );
    } catch (error) {
      this.logger.error("Restore user failed", error);
      return ResponseBuilder.internalError("Failed to restore user");
    }
  }
}
