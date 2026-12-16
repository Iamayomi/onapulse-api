import { Injectable } from "@nestjs/common";
import { UserStatus } from "@/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { ResponseBuilder, createNotFoundError } from "@/common/responses";
import { IApiResponse } from "@/common/interface/response.interface";
import { ActivateUserDto } from "@/presentation/user/dto/user.dto";
import { ActivateUserData } from "../interface/user.interface";

/**
 * ActivateUserUseCase
 * Reactivates a suspended user account (admin only)
 */
@Injectable()
export class ActivateUserUseCase {
  private readonly logger = new StructuredLogger(ActivateUserUseCase.name);

  constructor(
    private readonly userRepo: UserRepository,
  ) {}

  async execute(
    data: ActivateUserDto,
  ): Promise<IApiResponse<ActivateUserData>> {
    this.logger.entry('Executing ActivateUserUseCase', { userId: data.userId });
    try {
      const user = await this.userRepo.findByIdDomain(data.userId);
      if (!user) {
        return ResponseBuilder.error(createNotFoundError("User", "id"));
      }

      if (user.status === UserStatus.ACTIVE) {
        return ResponseBuilder.error("User is already active");
      }

      const updated = await this.userRepo.save(
        user.update({ status: UserStatus.ACTIVE }),
      );

      this.logger.info("User activated", { userId: data.userId });

      return ResponseBuilder.success(
        { user: updated.toJSON() },
        "User activated successfully",
      );
    } catch (error) {
      this.logger.error("Activate user failed", error);
      return ResponseBuilder.internalError("Failed to activate user");
    }
  }
}
