import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { CLICKHOUSE_BACKFILL_CONSTANTS } from "@/common/constants";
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
    const enabledRaw = this.config.get<string>(CLICKHOUSE_BACKFILL_CONSTANTS.ENV_ENABLED);
    const enabled = (enabledRaw ?? String(CLICKHOUSE_BACKFILL_CONSTANTS.DEFAULT_ENABLED)).toLowerCase() === "true";
    if (!enabled) return;
    if (!this.clickhouse.isEnabled()) {
      this.logger.log("ClickHouse backfill worker not started: ClickHouse is not configured");
      return;
    }
    const interval = Number(
      this.config.get<string>(CLICKHOUSE_BACKFILL_CONSTANTS.ENV_INTERVAL_MS) ?? CLICKHOUSE_BACKFILL_CONSTANTS.DEFAULT_INTERVAL_MS,
    );
    this.logger.log(`ClickHouse backfill worker started (interval=${interval}ms)`);
    this.timer = setInterval(() => void this.tick(), interval);
    setTimeout(() => void this.tick(), CLICKHOUSE_BACKFILL_CONSTANTS.STARTUP_DELAY_MS).unref?.();
  }

  async onModuleDestroy() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.stopped || this.running) return;
    this.running = true;
    try {
      const sources = await this.dataSourceRepo.listActive(CLICKHOUSE_BACKFILL_CONSTANTS.SOURCE_SCAN_LIMIT);
      for (const source of sources) {
        if (this.stopped) break;
        try {
          await this.backfill.execute({
            organizationId: source.organization_id,
            dataSourceId: source.id,
            actorUserId: null,
            requestId: undefined,
            limit: CLICKHOUSE_BACKFILL_CONSTANTS.BATCH_LIMIT,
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
