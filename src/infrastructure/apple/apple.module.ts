import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AppleOauthService } from "./apple-oauth.service";

@Module({
  imports: [ConfigModule],
  providers: [AppleOauthService],
  exports: [AppleOauthService],
})
export class AppleModule {}
