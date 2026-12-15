import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { RATE_LIMIT_CONSTANTS } from './common/constants/http.constants';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { StructuredLogger } from './common/logging/structured-logger';
import { BootstrapModule } from './bootstrap/bootstrap.module';
import { MainBootstrapModule } from './bootstrap/main.bootstrap';
import { configurationFactory } from './config/configuration.factory';
import type { EnvironmentConfig } from './config/config.types';
import { DomainModule } from './domain/domain.module';
import { InfrastructureModule } from './infrastructure/infrastructure.module';
import { PresentationModule } from './presentation/presentation.module';

/**
 * Onapulse API root module
 * Composes global configuration, infrastructure, and request handling.
 */
@Module({
  imports: [
    // Global application configuration from environment variables.
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configurationFactory],
      envFilePath: ['.env.local', '.env'],
    }),
    // Global request-rate protection.
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService<EnvironmentConfig, true>) => {

        return {
          throttlers: [
            {
              name: 'global',
              ttl: RATE_LIMIT_CONSTANTS.DEFAULT_WINDOW_MS,
              limit: RATE_LIMIT_CONSTANTS.DEFAULT_MAX_REQUESTS,
            },
            {
              name: 'per-user',
              ttl: RATE_LIMIT_CONSTANTS.PER_USER_WINDOW_MS,
              limit: RATE_LIMIT_CONSTANTS.PER_USER_MAX_REQUESTS,
            },
          ],
        };
      },
    }),
    // Application lifecycle and startup configuration logging.
    MainBootstrapModule,
    // HTTP server and API documentation bootstrap services.
    BootstrapModule,
    // Database connectors and external service adapters.
    InfrastructureModule,
    // HTTP controllers and transport contracts.
    PresentationModule,
    // Business rules and domain services.
    DomainModule,
  ],
  providers: [
    // Global rate limiting.
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    // Global request logging.
    {
      provide: APP_INTERCEPTOR,
      useClass: LoggingInterceptor,
    },
    // Global response formatting.
    {
      provide: APP_INTERCEPTOR,
      useClass: ResponseInterceptor,
    },
    // Global exception handling.
    {
      provide: APP_FILTER,
      useClass: HttpExceptionFilter,
    },
  ],
})
export class AppModule {
  private readonly logger = new StructuredLogger(AppModule.name);

  constructor() {
    this.logger.info('Onapulse API application module initialized');
  }
}
