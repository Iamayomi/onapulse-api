import { Injectable } from "@nestjs/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { ResponseBuilder, createNotFoundError } from "@/common/responses";
import { IApiResponse } from "@/common/interface/response.interface";
import { GetUserByEmailDto } from "@/presentation/user/dto/user.dto";
import { GetUserByEmailData } from "../interface/user.interface";

/**
 * GetUserByEmailUseCase
 * Looks up a user by their email address
 */
@Injectable()
export class GetUserByEmailUseCase {
  private readonly logger = new StructuredLogger(GetUserByEmailUseCase.name);

  constructor(private readonly userRepo: UserRepository) {}

  async execute(
    data: GetUserByEmailDto,
  ): Promise<IApiResponse<GetUserByEmailData>> {
    this.logger.entry('Executing GetUserByEmailUseCase', { hasEmail: !!data.email });
    try {
      const user = await this.userRepo.findByEmail(data.email);
      if (!user) {
        return ResponseBuilder.error(createNotFoundError("User", "email"));
      }
      return ResponseBuilder.success(
        { user: user.toJSON() },
        "User retrieved successfully",
      );
    } catch (error) {
      this.logger.error("Get user by email failed", error);
      return ResponseBuilder.internalError("Failed to retrieve user");
    }
  }
}
