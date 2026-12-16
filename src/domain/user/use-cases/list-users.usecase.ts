import { Injectable } from "@nestjs/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { ResponseBuilder } from "@/common/responses";
import { IApiResponse } from "@/common/interface/response.interface";
import { ListUsersQueryDto } from "@/presentation/user/dto/user.dto";
import { GetAllUsersData } from "../interface/user.interface";

/**
 * ListUsersUseCase
 * Lists all users (admin only) with optional email filter and pagination
 */
@Injectable()
export class ListUsersUseCase {
  private readonly logger = new StructuredLogger(ListUsersUseCase.name);

  constructor(private readonly userRepo: UserRepository) {}

  async execute(
    data: ListUsersQueryDto,
  ): Promise<IApiResponse<GetAllUsersData>> {
    this.logger.entry('Executing ListUsersUseCase', { page: data.page, limit: data.limit, status: data.status, includeDeleted: data.includeDeleted });
    try {
      const safePage = Math.max(1, data.page ?? 1);
      const safeLimit = Math.min(Math.max(1, data.limit ?? 10), 100);
      const { users, total } = await this.userRepo.findAllPaginated(
        {
          email: data.email,
          status: data.status,
          includeDeleted: data.includeDeleted,
        },
        safePage,
        safeLimit,
      );

      const totalPages = Math.ceil(total / safeLimit);

      return ResponseBuilder.success(
        {
          users,
          pagination: {
            page: safePage,
            limit: safeLimit,
            total,
            totalPages,
            hasNext: safePage < totalPages,
            hasPrevious: safePage > 1,
          },
        },
        "Users retrieved successfully",
      );
    } catch (error) {
      this.logger.error("List users failed", error);
      return ResponseBuilder.internalError("Failed to retrieve users");
    }
  }
}
