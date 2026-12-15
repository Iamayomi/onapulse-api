import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { GitHubOauthService } from "./github-oauth.service";

@Module({
  imports: [ConfigModule],
  providers: [GitHubOauthService],
  exports: [GitHubOauthService],
})
export class GitHubModule {}
