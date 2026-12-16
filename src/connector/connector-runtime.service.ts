import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ConnectorEnvKey, DataSourceEngine } from "@/common/enums";
import { ConnectorControlPlaneClient } from "./connector-control-plane.client";
import { ConnectorSyncService } from "./connector-sync.service";

const CONNECTOR_DEFAULT_POLL_MS = 10_000 as const;
const CONNECTOR_MIN_POLL_MS = 1_000 as const;
const CONNECTOR_MAX_BACKOFF_MS = 60_000 as const;
const CONNECTOR_JITTER_RATIO = 0.2 as const;
const CONNECTOR_VERSION = "onapulse-connector/0.2.0" as const;

@Injectable()
export class ConnectorRuntimeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ConnectorRuntimeService.name);
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private running = false;
  private failures = 0;

  constructor(
    private readonly config: ConfigService,
    private readonly cp: ConnectorControlPlaneClient,
    private readonly sync: ConnectorSyncService,
  ) {}

  async onModuleInit() {
    const enabled = (this.config.get<string>(ConnectorEnvKey.ENABLED) || "true").toLowerCase() !== "false";
    if (!enabled) {
      this.logger.log(`Connector runtime disabled (${ConnectorEnvKey.ENABLED}=false)`);
      return;
    }
    this.cp.assertConfigured();
    this.logger.log(`Connector runtime starting for connector ${this.cp.getId()}`);
    await this.tick();
    this.scheduleNext(Number(this.config.get<string>(ConnectorEnvKey.POLL_MS) || CONNECTOR_DEFAULT_POLL_MS));
  }

  async onModuleDestroy() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }

  private scheduleNext(baseMs: number) {
    if (this.stopped) return;
    const base = Math.max(CONNECTOR_MIN_POLL_MS, baseMs);
    const backoff = Math.min(base * Math.max(1, 2 ** Math.min(this.failures, 4)), CONNECTOR_MAX_BACKOFF_MS);
    const jitter = Math.floor(Math.random() * Math.max(1, Math.floor(backoff * CONNECTOR_JITTER_RATIO)));
    this.timer = setTimeout(() => void this.tick().finally(() => this.scheduleNext(base)), backoff + jitter);
  }

  private async tick() {
    if (this.stopped || this.running) return;
    this.running = true;
    try {
      await this.cp.heartbeat(CONNECTOR_VERSION, null, {
        engines: [DataSourceEngine.POSTGRESQL, DataSourceEngine.MYSQL, DataSourceEngine.MSSQL, DataSourceEngine.MONGODB],
        mode: "outbound-polling",
      });
      const work = await this.cp.getWork();
      if (work.instructions?.mode === "paused") {
        this.logger.log("Source paused; skipping sync cycle");
        return;
      }
      const result = await this.sync.syncOnce(work);
      this.logger.log(`Sync cycle completed: ${JSON.stringify(result)}`);
      this.failures = 0;
      await this.cp.heartbeat(CONNECTOR_VERSION, null, {
        engines: [DataSourceEngine.POSTGRESQL, DataSourceEngine.MYSQL, DataSourceEngine.MSSQL, DataSourceEngine.MONGODB],
        mode: "outbound-polling",
        lastResult: result,
      });
    } catch (error) {
      this.failures++;
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Connector cycle failed (failure=${this.failures}): ${message}`);
      try {
        await this.cp.heartbeat(CONNECTOR_VERSION, "CONNECTOR_CYCLE_FAILED", {
          engines: [DataSourceEngine.POSTGRESQL, DataSourceEngine.MYSQL, DataSourceEngine.MSSQL, DataSourceEngine.MONGODB],
          failures: this.failures,
        });
      } catch {}
    } finally {
      this.running = false;
    }
  }
}
