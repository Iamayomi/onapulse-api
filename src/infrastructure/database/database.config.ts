/**
 * Wokka Server - OPTIMIZED POSTGRESQL CONFIGURATION
 *
 * Production-ready PostgreSQL configuration for TypeORM
 */

import { join } from "node:path";
import { TypeOrmModuleOptions } from "@nestjs/typeorm";
import { ConfigService } from "@nestjs/config";
import { DataSourceOptions } from "typeorm";
import { DatabaseConfig, AppConfig } from "../../config/config.types";

/**
 * Creates optimized TypeORM configuration from ConfigService
 */
export const createTypeOrmOptions = (
  configService: ConfigService,
): TypeOrmModuleOptions => {
  const dbConfig = configService.get<DatabaseConfig>("database");
  const appConfig = configService.get<AppConfig>("app");

  const nodeEnv = appConfig?.node_env?.toLowerCase() || "production";
  const isLocalDevelopment = nodeEnv === "development";

  if (!dbConfig) {
    throw new Error("Database configuration not found");
  }

  const config: TypeOrmModuleOptions = {
    type: "postgres",
    url: dbConfig.uri,
    ssl: dbConfig.ssl
      ? { rejectUnauthorized: dbConfig.ssl_reject_unauthorized }
      : false,

    // Entity and migration management
    entities: [join(__dirname, "..", "**", "*.entity.{ts,js}")],
    synchronize: dbConfig?.synchronize ?? false,
    migrationsRun: !isLocalDevelopment,
    // Load compiled JS migrations only. TS migration sources are executed via the
    // TypeORM CLI (tsx/ts-node); loading them at app runtime causes ESM/CJS loader
    // errors under Node 24.
    migrations: isLocalDevelopment
      ? []
      : [join(__dirname, "..", "..", "..", "migrations", "*.js")],

    // PostgreSQL connection pool options
    extra: {
      max: dbConfig.max_pool_size || 20,
      min: dbConfig.min_pool_size || 2,
      idleTimeoutMillis: dbConfig.idle_timeout_ms || 30000,
      connectionTimeoutMillis: dbConfig.connect_timeout_ms || 10000,
    },

    // Performance optimizations
    logging: isLocalDevelopment ? ["error", "warn"] : false,
    logger: "advanced-console",
    maxQueryExecutionTime: isLocalDevelopment ? 5000 : 10000,

    // Connection behavior
    retryAttempts: 10,
    retryDelay: 3000,

    // Disable auto-loading
    autoLoadEntities: false,

    // Disable query caching
    cache: false,

    // Schema management
    dropSchema: false,
  };

  return config;
};

export const dataSourceOptions: DataSourceOptions = {
  type: "postgres",
  host: process.env.DB_HOST || "localhost",
  port: parseInt(process.env.DB_PORT || "5432"),
  username: process.env.DB_USERNAME || "postgres",
  password: process.env.DB_PASSWORD || "myserver",
  database: process.env.DB_NAME || "onapulse",
  ssl:
    process.env.DB_SSL === "true" || process.env.DB_SSL === "1"
      ? {
          rejectUnauthorized:
            process.env.DB_SSL_REJECT_UNAUTHORIZED !== "false",
        }
      : false,
  entities: [join(__dirname, "..", "**", "*.entity.{ts,js}")],
  migrations: [join(__dirname, "..", "..", "..", "migrations", "*.{ts,js}")],
  synchronize: false,
};
