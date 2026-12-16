import { Injectable } from "@nestjs/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { ResponseBuilder } from "@/common/responses";
import { IApiResponse } from "@/common/interface/response.interface";

@Injectable()
export class DeleteAccountUseCase {
  private readonly logger = new StructuredLogger(DeleteAccountUseCase.name);

  constructor(private readonly userRepo: UserRepository) {}

  async execute(data: {
    userId: string;
    permanent?: boolean;
  }): Promise<IApiResponse<null>> {
    this.logger.entry('Executing DeleteAccountUseCase', { userId: data?.userId, permanent: data?.permanent });
    try {
      const user = await this.userRepo.findByIdDomainWithDeleted(data.userId);
      if (!user) {
        return ResponseBuilder.success(null, "Account deleted successfully");
      }

      if (data.permanent) {
        await this.userRepo.hardDeleteDomain(data.userId);
        this.logger.info("Account permanently deleted", {
          userId: data.userId,
        });
        return ResponseBuilder.success(null, "Account permanently deleted");
      }

      await this.userRepo.deleteDomain(data.userId);

      this.logger.info("Account deleted", { userId: data.userId });

      return ResponseBuilder.success(null, "Account deleted successfully");
    } catch (error) {
      this.logger.error("Failed to delete account", {
        error: error instanceof Error ? error.message : "Unknown error",
      });
      return ResponseBuilder.internalError("Failed to delete account");
    }
  }
}
