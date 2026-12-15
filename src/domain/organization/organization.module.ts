import { Module } from "@nestjs/common";
import { InfrastructureModule } from "@/infrastructure/infrastructure.module";
import { SlugUtil } from "@/common/utils/slug.util";
import { AuditModule } from "@/domain/audit/audit.module";
import { AddOrganizationMemberUseCase } from "./use-cases/add-organization-member.usecase";
import { CreateOrganizationUseCase } from "./use-cases/create-organization.usecase";
import { GetOrganizationUseCase } from "./use-cases/get-organization.usecase";
import { ListMyOrganizationsUseCase } from "./use-cases/list-my-organizations.usecase";
import { ListOrganizationMembersUseCase } from "./use-cases/list-organization-members.usecase";
import { RemoveOrganizationMemberUseCase } from "./use-cases/remove-organization-member.usecase";
import { TransferOrganizationOwnershipUseCase } from "./use-cases/transfer-organization-ownership.usecase";
import { UpdateOrganizationMemberRoleUseCase } from "./use-cases/update-organization-member-role.usecase";
import { OrganizationPolicy } from "./policies/organization.policy";

/**
 * OrganizationModule
 * Workspace lifecycle, membership management, and tenant-context checks.
 * Repositories come from InfrastructureModule; audit events go through
 * AuditModule.
 */
@Module({
  imports: [InfrastructureModule, AuditModule],
  providers: [
    AddOrganizationMemberUseCase,
    CreateOrganizationUseCase,
    GetOrganizationUseCase,
    ListMyOrganizationsUseCase,
    ListOrganizationMembersUseCase,
    RemoveOrganizationMemberUseCase,
    TransferOrganizationOwnershipUseCase,
    UpdateOrganizationMemberRoleUseCase,
    OrganizationPolicy,
    SlugUtil,
  ],
  exports: [
    AddOrganizationMemberUseCase,
    CreateOrganizationUseCase,
    GetOrganizationUseCase,
    ListMyOrganizationsUseCase,
    ListOrganizationMembersUseCase,
    RemoveOrganizationMemberUseCase,
    TransferOrganizationOwnershipUseCase,
    UpdateOrganizationMemberRoleUseCase,
    OrganizationPolicy,
  ],
})
export class OrganizationModule {}
