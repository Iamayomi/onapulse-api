import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { DatabaseModule } from "@/infrastructure/database";
import { GoogleOauthService } from "./google-oauth.service";

@Module({
  imports: [ConfigModule, DatabaseModule],
  providers: [GoogleOauthService],
  exports: [GoogleOauthService],
})
export class GoogleModule {}
