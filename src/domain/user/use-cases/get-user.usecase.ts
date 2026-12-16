import { Injectable } from "@nestjs/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { ResponseBuilder, createNotFoundError } from "@/common/responses";
import { IApiResponse } from "@/common/interface/response.interface";
import { GetUserDto } from "@/presentation/user/dto/user.dto";
import { GetUserData } from "../interface/user.interface";

/**
 * GetUserUseCase
 * Retrieves a user by ID
 */
@Injectable()
export class GetUserUseCase {
  private readonly logger = new StructuredLogger(GetUserUseCase.name);

  constructor(private readonly userRepo: UserRepository) {}

  async execute(data: GetUserDto): Promise<IApiResponse<GetUserData>> {
    this.logger.entry('Executing GetUserUseCase', { userId: data.id });
    try {
      const user = await this.userRepo.findByIdDomain(data.id);
      if (!user) {
        return ResponseBuilder.error(createNotFoundError("User", "id"));
      }
      return ResponseBuilder.success(
        { user: user.toJSON() },
        "User retrieved successfully",
      );
    } catch (error) {
      this.logger.error("Get user failed", error);
      return ResponseBuilder.internalError("Failed to retrieve user");
    }
  }
}
