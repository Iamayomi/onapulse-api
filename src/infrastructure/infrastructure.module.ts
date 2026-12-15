import { Module } from "@nestjs/common";
import { AuthInfrastructureModule } from "@/infrastructure/auth/auth.module";
import { CacheModule } from "@/infrastructure/cache/cache.module";
import { CloudinaryModule } from "@/infrastructure/cloudinary/cloudinary.module";
import { DatabaseModule } from "@/infrastructure/database/database.module";
import { GitHubModule } from "@/infrastructure/github/github.module";
import { GoogleModule } from "@/infrastructure/google/google.module";
import { ResendModule } from "@/infrastructure/resend/resend.module";

/**
 * Infrastructure Module
 * Aggregates infrastructure adapters (database, auth, cache, external services).
 */
@Module({
  imports: [
    DatabaseModule,
    CacheModule,
    AuthInfrastructureModule,
    CloudinaryModule,
    GoogleModule,
    GitHubModule,
    ResendModule,
  ],
  exports: [
    DatabaseModule,
    CacheModule,
    AuthInfrastructureModule,
    CloudinaryModule,
    GoogleModule,
    GitHubModule,
    ResendModule,
  ],
})
export class InfrastructureModule {}
