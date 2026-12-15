import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { CLOUDINARY_SERVICE } from "@/config";
import { v2 as Cloudinary } from "cloudinary";
import { ConfigService } from "@nestjs/config";
import { EnvironmentConfig } from "@/config";
import { CloudinaryService } from "./cloudinary.service";

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: CLOUDINARY_SERVICE,
      inject: [ConfigService],
      useFactory: (configService: ConfigService<EnvironmentConfig>) => {
        const cloud_name = configService.get<string>("cloudinary.cloud_name", {
          infer: true,
        });
        const api_key = configService.get<string>("cloudinary.api_key", {
          infer: true,
        });
        const api_secret = configService.get<string>("cloudinary.api_secret", {
          infer: true,
        });
        Cloudinary.config({ cloud_name, api_key, api_secret, secure: true });
        return Cloudinary;
      },
    },
    CloudinaryService,
  ],
  exports: [CLOUDINARY_SERVICE, CloudinaryService],
})
export class CloudinaryModule {}
