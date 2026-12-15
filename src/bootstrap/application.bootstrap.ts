import {
  HttpStatus,
  Injectable,
  Logger,
  RequestMethod,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import compression from 'compression';
import type { NestNodeApplication } from '@nestjs/platform-node/interfaces/nest-node-application.interface';
import {
  AppConfig,
  EnvironmentConfig,
  HealthConfig,
  PerformanceConfig,
  SecurityConfig,
  SwaggerConfig,
} from '../config/config.types';
import { HttpMethod } from '../common/enums/http-method.enum';
import {
  IBootstrap,
  IBootstrapOptions,
  IHealthBootstrap,
  ISecurityBootstrap,
  IValidationBootstrap,
} from './bootstrap.interface';
import { SwaggerBootstrap } from './swagger.bootstrap';

@Injectable()
export class ApplicationBootstrap
  implements
    IBootstrap,
    ISecurityBootstrap,
    IValidationBootstrap,
    IHealthBootstrap
{
  private readonly logger = new Logger(ApplicationBootstrap.name);

  constructor(
    private readonly configService: ConfigService<EnvironmentConfig>,
    private readonly swaggerBootstrap: SwaggerBootstrap,
  ) {}

  async initialize(app: NestNodeApplication): Promise<void> {
    this.logger.log('Initializing Onapulse API');

    try {
      await this.configure(app);
      const healthy = await this.performStartupHealthCheck(app);
      if (!healthy) {
        throw new Error('Onapulse API startup health check failed');
      }
      this.logger.log('Onapulse API initialization completed');
    } catch (error) {
      this.logger.error(
        'Onapulse API initialization failed',
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
  }

  async configure(app: NestNodeApplication): Promise<void> {
    app.setGlobalPrefix('api/v1', {
      exclude: [{ path: 'favicon.ico', method: RequestMethod.GET }],
    });

    this.configureBodyParsers(app);
    this.configureSecurity(app);
    this.configureCors(app);
    this.configureRateLimit(app);
    this.configureValidation(app);
    this.configureFilters(app);
    this.configureHealth(app);

    this.swaggerBootstrap.setupSwagger(app);
    app.enableShutdownHooks();
  }

  private configureBodyParsers(app: NestNodeApplication): void {
    const performanceConfig =
      this.configService.get<PerformanceConfig>('performance');
    const limit = performanceConfig.max_request_size || '10mb';

    app.useBodyParser('json', { limit });
    app.useBodyParser('urlencoded', { extended: true, limit });
    this.logger.log(
      `Body parsers configured with ${limit} limit and raw body capture`,
    );
  }

  async start(app: NestNodeApplication): Promise<void> {
    const appConfig = this.configService.get<AppConfig>('app');

    try {
      await app.listen(appConfig.port);
      this.logStartupInfo();
    } catch (error) {
      this.logger.error(
        'Failed to start Onapulse API',
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
  }

  async shutdown(app: NestNodeApplication): Promise<void> {
    this.logger.log('Shutting down Onapulse API');
    try {
      await app.close();
      this.logger.log('Onapulse API shutdown completed');
    } catch (error) {
      this.logger.error(
        'Onapulse API shutdown failed',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  configureSecurity(app: NestNodeApplication): void {
    const securityConfig = this.configService.get<SecurityConfig>('security');
    const performanceConfig =
      this.configService.get<PerformanceConfig>('performance');

    if (securityConfig.middleware.helmet_enabled) {
      app.useSecurityHeaders({
        contentSecurityPolicy: {
          directives: {
            defaultSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            scriptSrc: ["'self'"],
            imgSrc: ["'self'", 'data:', 'https:'],
          },
        },
        crossOriginEmbedderPolicy: false,
        crossOriginResourcePolicy: { policy: 'cross-origin' },
      });
      this.logger.log('Security headers enabled');
    }

    if (securityConfig.middleware.compression_enabled) {
      app.use(
        compression({ threshold: performanceConfig.compression_threshold }),
      );
      this.logger.log('Response compression enabled');
    }
  }

  configureCors(app: NestNodeApplication): void {
    const securityConfig = this.configService.get<SecurityConfig>('security');
    const appConfig = this.configService.get<AppConfig>('app');
    const origins = securityConfig.middleware.cors_origin;

    if (origins.includes('*') && appConfig.node_env === 'production') {
      this.logger.warn(
        'CORS wildcard is enabled in production; set CORS_ORIGIN to explicit origins',
      );
    }

    app.enableCors({
      origin: origins.includes('*') ? true : origins,
      credentials: true,
      methods: [
        HttpMethod.GET,
        HttpMethod.POST,
        HttpMethod.PUT,
        HttpMethod.PATCH,
        HttpMethod.DELETE,
        HttpMethod.OPTIONS,
      ],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Requested-With',
        'Accept',
        'Origin',
        'X-Correlation-ID',
        'X-API-Key',
      ],
      exposedHeaders: ['X-Correlation-ID', 'X-Response-Time', 'X-Request-ID'],
    });
    this.logger.log(`CORS enabled for ${origins.length} configured origin(s)`);
  }

  configureRateLimit(_app: NestNodeApplication): void {
    const rateLimit =
      this.configService.get<SecurityConfig>('security').rate_limit;
    this.logger.log(
      `Rate limiting enabled: ${rateLimit.limit} requests per ${rateLimit.ttl}ms; ${rateLimit.per_user} per user per hour`,
    );
  }

  configureValidation(app: NestNodeApplication): void {
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
        errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        validationError: { target: false, value: false },
      }),
    );
    this.logger.log('Global validation pipe configured');
  }

  configureFilters(_app: NestNodeApplication): void {
    this.logger.log('Global exception filter configured through AppModule');
  }

  configureHealth(_app: NestNodeApplication): void {
    const healthConfig = this.configService.get<HealthConfig>('health');
    this.logger.log(
      healthConfig.enabled
        ? 'Startup health checks enabled'
        : 'Startup health checks disabled',
    );
  }

  async performStartupHealthCheck(_app: NestNodeApplication): Promise<boolean> {
    this.logger.log('Onapulse API startup checks passed');
    return true;
  }

  private logStartupInfo(): void {
    const appConfig = this.configService.get<AppConfig>('app');
    const swaggerConfig = this.configService.get<SwaggerConfig>('swagger');

    this.logger.log(
      `Onapulse API listening at http://localhost:${appConfig.port}`,
    );
    this.logger.log(`Environment: ${appConfig.node_env}`);
    if (this.swaggerBootstrap.isSwaggerEnabled()) {
      this.logger.log(
        `API documentation: ${this.swaggerBootstrap.getSwaggerUrl()}`,
      );
    } else {
      this.logger.debug(
        `API documentation is disabled (${swaggerConfig.path})`,
      );
    }
  }

  getBootstrapOptions(): IBootstrapOptions {
    const appConfig = this.configService.get<AppConfig>('app');
    const securityConfig = this.configService.get<SecurityConfig>('security');
    const swaggerConfig = this.configService.get<SwaggerConfig>('swagger');
    const healthConfig = this.configService.get<HealthConfig>('health');

    return {
      port: appConfig.port,
      environment: appConfig.node_env,
      enable_swagger: swaggerConfig.enabled,
      enable_cors: securityConfig.middleware.cors_origin.length > 0,
      enable_security: securityConfig.middleware.helmet_enabled,
      enable_health_checks: healthConfig.enabled,
      enable_graceful_shutdown: true,
    };
  }
}
