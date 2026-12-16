import { Injectable } from "@nestjs/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { ResponseBuilder, createNotFoundError } from "@/common/responses";
import { IApiResponse } from "@/common/interface/response.interface";
import { GetCurrentUserDto } from "@/presentation/user/dto/user.dto";
import { GetCurrentUserData } from "../interface/user.interface";

/**
 * GetCurrentUserUseCase
 * Returns the authenticated user's profile and metadata
 */
@Injectable()
export class GetCurrentUserUseCase {
  private readonly logger = new StructuredLogger(GetCurrentUserUseCase.name);

  constructor(private readonly userRepo: UserRepository) {}

  async execute(
    data: GetCurrentUserDto,
  ): Promise<IApiResponse<GetCurrentUserData>> {
    this.logger.entry('Executing GetCurrentUserUseCase', { userId: data.userId });
    try {
      const user = await this.userRepo.findByIdDomain(data.userId);
      if (!user) {
        return ResponseBuilder.error(createNotFoundError("User", "id"));
      }
      return ResponseBuilder.success(
        { user: user.toJSON() },
        "Current user retrieved successfully",
      );
    } catch (error) {
      this.logger.error("Get current user failed", error);
      return ResponseBuilder.internalError("Failed to retrieve current user");
    }
  }
}
