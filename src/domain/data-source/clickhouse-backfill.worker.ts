import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ClickHouseService } from "@/infrastructure/clickhouse/clickhouse.service";
import { DataSourceRepository } from "@/infrastructure/database/data-source/data-source.repository";
import { BackfillClickHouseUseCase } from "./use-cases/backfill-clickhouse.usecase";

@Injectable()
export class ClickHouseBackfillWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ClickHouseBackfillWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private stopped = false;

  constructor(
    private readonly config: ConfigService,
    private readonly clickhouse: ClickHouseService,
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly backfill: BackfillClickHouseUseCase,
  ) {}

  onModuleInit() {
    const enabled = (this.config.get<string>("CLICKHOUSE_BACKFILL_WORKER_ENABLED") || "false").toLowerCase() === "true";
    if (!enabled) return;
    if (!this.clickhouse.isEnabled()) {
      this.logger.log("ClickHouse backfill worker not started: ClickHouse is not configured");
      return;
    }
    const interval = Number(this.config.get<string>("CLICKHOUSE_BACKFILL_INTERVAL_MS") || 60000);
    this.logger.log(`ClickHouse backfill worker started (interval=${interval}ms)`);
    this.timer = setInterval(() => void this.tick(), interval);
    // kick once soon
    setTimeout(() => void this.tick(), 5000).unref?.();
  }

  async onModuleDestroy() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.stopped || this.running) return;
    this.running = true;
    try {
      const sources = await this.dataSourceRepo.listActive(100);
      for (const source of sources) {
        if (this.stopped) break;
        try {
          await this.backfill.execute({
            organizationId: source.organization_id,
            dataSourceId: source.id,
            actorUserId: null,
            requestId: undefined,
            limit: 500,
            resetCursor: false,
          });
        } catch (err) {
          this.logger.warn(`ClickHouse backfill failed for source ${source.id}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    } catch (err) {
      this.logger.warn(`ClickHouse backfill worker tick failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.running = false;
    }
  }
}
