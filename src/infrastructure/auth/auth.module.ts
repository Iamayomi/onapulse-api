import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import type { EnvironmentConfig } from '@/config';
import { CacheModule } from '@/infrastructure/cache/cache.module';
import { JwtGenerationService } from './jwt/jwt-generation.service';
import { JwtValidationService } from './jwt/jwt-validation.service';
import { SessionService } from './session/session.service';

@Module({
  imports: [
    ConfigModule,
    CacheModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService<EnvironmentConfig, true>) => {
        const jwt = configService.get('jwt', { infer: true });
        return {
          secret: jwt.secret,
          signOptions: { expiresIn: jwt.expires_in as any },
        };
      },
    }),
  ],
  providers: [JwtGenerationService, JwtValidationService, SessionService],
  exports: [
    JwtModule,
    JwtGenerationService,
    JwtValidationService,
    SessionService,
  ],
})
export class AuthInfrastructureModule {}
