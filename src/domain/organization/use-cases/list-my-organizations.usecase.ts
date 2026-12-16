import { Injectable } from "@nestjs/common";
import { IApiResponse } from "@/common/interface/response.interface";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { ResponseBuilder } from "@/common/responses";
import { OrganizationRepository } from "@/infrastructure/database/organization/organization.repository";
import {
  ListMyOrganizationsData,
  ListMyOrganizationsInput,
} from "../interface/organization.interface";

/**
 * ListMyOrganizationsUseCase
 * Lists the organizations a user holds an active membership in, with the role
 * held in each. This is the workspace switcher's data source.
 */
@Injectable()
export class ListMyOrganizationsUseCase {
  private readonly logger = new StructuredLogger(ListMyOrganizationsUseCase.name);

  constructor(private readonly organizationRepo: OrganizationRepository) {}

  async execute(
    input: ListMyOrganizationsInput,
  ): Promise<IApiResponse<ListMyOrganizationsData>> {
    this.logger.entry('Executing ListMyOrganizationsUseCase', { userId: input.userId });
    try {
      const rows = await this.organizationRepo.findForUser(input.userId);

      return ResponseBuilder.success(
        {
          organizations: rows.map(row => ({
            ...row.organization.toJSON(),
            role: row.role,
          })),
          total: rows.length,
        },
        "Organizations retrieved successfully",
      );
    } catch (error) {
      this.logger.error("List organizations failed", error);
      return ResponseBuilder.internalError(
        "Failed to retrieve organizations",
      );
    }
  }
}
