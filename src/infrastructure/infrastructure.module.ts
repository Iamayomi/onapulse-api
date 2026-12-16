import { Module } from "@nestjs/common";
import { AuthInfrastructureModule } from "@/infrastructure/auth/auth.module";
import { CacheModule } from "@/infrastructure/cache/cache.module";
import { CloudinaryModule } from "@/infrastructure/cloudinary/cloudinary.module";
import { DatabaseModule } from "@/infrastructure/database/database.module";
import { GitHubModule } from "@/infrastructure/github/github.module";
import { GoogleModule } from "@/infrastructure/google/google.module";
import { AppleModule } from "@/infrastructure/apple/apple.module";
import { ResendModule } from "@/infrastructure/resend/resend.module";
import { QueueModule } from "@/infrastructure/queue/queue.module";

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
    AppleModule,
    ResendModule,
    QueueModule,
  ],
  exports: [
    DatabaseModule,
    CacheModule,
    AuthInfrastructureModule,
    CloudinaryModule,
    GoogleModule,
    GitHubModule,
    AppleModule,
    ResendModule,
    QueueModule,
  ],
})
export class InfrastructureModule {}
