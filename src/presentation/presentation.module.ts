import { Module } from "@nestjs/common";
import { DomainModule } from "@/domain/domain.module";
import { InfrastructureModule } from "@/infrastructure/infrastructure.module";
import { AuthController } from "./auth/auth.controller";
import { UserController } from "./user/user.controller";

/**
 * Presentation Module
 * Groups HTTP controllers, request contracts, and response mapping.
 */
@Module({
  imports: [InfrastructureModule, DomainModule],
  controllers: [AuthController, UserController],
})
export class PresentationModule {}
