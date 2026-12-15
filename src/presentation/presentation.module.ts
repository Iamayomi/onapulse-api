import { Module } from "@nestjs/common";
import { DomainModule } from "@/domain/domain.module";
import { InfrastructureModule } from "@/infrastructure/infrastructure.module";
import { OrganizationContextGuard } from "@/infrastructure/auth/guards/organization-context.guard";
import { AuthController } from "./auth/auth.controller";
import { UserController } from "./user/user.controller";
import { OrganizationController } from "./organization/organization.controller";

/**
 * Presentation Module
 * Groups HTTP controllers, request contracts, and response mapping.
 */
@Module({
  imports: [InfrastructureModule, DomainModule],
  controllers: [AuthController, UserController, OrganizationController],
  providers: [OrganizationContextGuard],
})
export class PresentationModule {}
