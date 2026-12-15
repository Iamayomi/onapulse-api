import { Injectable, OnModuleInit } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { Collections } from "@/common/enums/collection.enum";

/**
 * Database Warmup Service
 *
 * Ensures database connection is ready and warmed up at application startup.
 * This prevents cold start delays on first API requests.
 */
@Injectable()
export class DatabaseWarmupService implements OnModuleInit {
  private readonly logger = new StructuredLogger(DatabaseWarmupService.name);

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit() {
    try {
      this.logger.info("Starting database connection warmup...");
      const startTime = Date.now();

      // Test connection
      await this.dataSource.query("SELECT 1");

      // Warm up common queries on the control-plane tables
      await Promise.all([
        this.dataSource.query(
          `SELECT COUNT(*) FROM ${Collections.USERS} WHERE deleted_at IS NULL`,
        ),
        this.dataSource.query(
          `SELECT COUNT(*) FROM ${Collections.ORGANIZATIONS} WHERE deleted_at IS NULL`,
        ),
        this.dataSource.query(
          `SELECT COUNT(*) FROM ${Collections.ORGANIZATION_MEMBERSHIPS} WHERE deleted_at IS NULL`,
        ),
      ]);

      const duration = Date.now() - startTime;
      this.logger.info("Database connection warmup completed", {
        duration_ms: duration,
      });
    } catch (error) {
      this.logger.error(
        "Database warmup failed",
        error instanceof Error
          ? error
          : new Error(
              typeof error === "string"
                ? error
                : (JSON.stringify(error) ?? "Unknown error"),
            ),
      );
      // Don't throw - let app start even if warmup fails
    }
  }
}
