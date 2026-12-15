import { INestApplication } from "@nestjs/common";
import { OpenAPIObject } from "@nestjs/swagger";
import type { NestNodeApplication } from "@nestjs/platform-node/interfaces/nest-node-application.interface";

/**
 * Bootstrap Interface
 * Defines the contract for bootstrap operations
 */
export interface IBootstrap {
  /**
   * Initialize the application
   */
  initialize(app: NestNodeApplication): Promise<void>;

  /**
   * Configure the application
   */
  configure(app: NestNodeApplication): Promise<void>;

  /**
   * Start the application
   */
  start(app: NestNodeApplication): Promise<void>;

  /**
   * Shutdown the application
   */
  shutdown(app: NestNodeApplication): Promise<void>;
}

/**
 * Swagger Bootstrap Interface
 */
export interface ISwaggerBootstrap {
  /**
   * Setup Swagger documentation
   */
  setupSwagger(app: INestApplication): void;

  /**
   * Get Swagger configuration (returns NestJS DocumentBuilder config)
   */
  getSwaggerConfig(): Omit<OpenAPIObject, "paths">;

  /**
   * Check if Swagger should be enabled
   */
  isSwaggerEnabled(): boolean;

  /**
   * Get Swagger URL
   */
  getSwaggerUrl(): string;

  /**
   * Generate OpenAPI JSON
   */
  generateOpenApiJson(app: INestApplication): OpenAPIObject;

  /**
   * Export OpenAPI specification to file
   */
  exportOpenApiSpec(document: OpenAPIObject): void;
}

/**
 * Application Bootstrap Options
 */
export interface IBootstrapOptions {
  port: number;
  environment: string;
  enable_swagger: boolean;
  enable_cors: boolean;
  enable_security: boolean;
  enable_health_checks: boolean;
  enable_graceful_shutdown: boolean;
}

/**
 * OpenAPI Info Interface
 */
export interface IOpenApiInfo {
  title: string;
  description: string;
  version: string;
  contact?: IOpenApiContact;
  license?: IOpenApiLicense;
}

/**
 * OpenAPI Contact Interface
 */
export interface IOpenApiContact {
  name?: string;
  url?: string;
  email?: string;
}

/**
 * OpenAPI License Interface
 */
export interface IOpenApiLicense {
  name: string;
  url?: string;
}

/**
 * Security Bootstrap Interface
 */
export interface ISecurityBootstrap {
  /**
   * Configure security middleware
   */
  configureSecurity(app: NestNodeApplication): void;

  /**
   * Configure CORS
   */
  configureCors(app: NestNodeApplication): void;

  /**
   * Configure rate limiting
   */
  configureRateLimit(app: NestNodeApplication): void;
}

/**
 * Validation Bootstrap Interface
 */
export interface IValidationBootstrap {
  /**
   * Configure global validation pipes
   */
  configureValidation(app: NestNodeApplication): void;

  /**
   * Configure global filters
   */
  configureFilters(app: NestNodeApplication): void;
}

/**
 * Health Bootstrap Interface
 */
export interface IHealthBootstrap {
  /**
   * Configure health checks
   */
  configureHealth(app: NestNodeApplication): void;

  /**
   * Perform startup health check
   */
  performStartupHealthCheck(app: NestNodeApplication): Promise<boolean>;
}

/**
 * Application Bootstrap Options
 */
export interface IBootstrapOptions {
  port: number;
  environment: string;
  enable_swagger: boolean;
  enable_cors: boolean;
  enable_security: boolean;
  enable_health_checks: boolean;
  enable_graceful_shutdown: boolean;
}
