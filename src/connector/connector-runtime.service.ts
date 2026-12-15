import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ConnectorControlPlaneClient } from "./connector-control-plane.client";
import { ConnectorSyncService } from "./connector-sync.service";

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
    const enabled = (this.config.get<string>("CONNECTOR_ENABLED") || "true").toLowerCase() !== "false";
    if (!enabled) {
      this.logger.log("Connector runtime disabled (CONNECTOR_ENABLED=false)");
      return;
    }
    this.cp.assertConfigured();
    this.logger.log(`Connector runtime starting for connector ${this.cp.getId()}`);
    await this.tick();
    this.scheduleNext(Number(this.config.get<string>("CONNECTOR_POLL_MS") || 10000));
  }

  async onModuleDestroy() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }

  private scheduleNext(baseMs: number) {
    if (this.stopped) return;
    const backoff = Math.min(baseMs * Math.max(1, 2 ** Math.min(this.failures, 4)), 5 * 60_000);
    const jitter = Math.floor(Math.random() * Math.min(1000, Math.max(1, backoff / 4)));
    this.timer = setTimeout(() => void this.tick().finally(() => this.scheduleNext(baseMs)), backoff + jitter);
  }

  private async tick() {
    if (this.stopped || this.running) return;
    this.running = true;
    try {
      await this.cp.heartbeat("onapulse-connector/0.2.0", null, {
        engines: ["postgresql", "mysql", "mssql", "mongodb"],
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
      await this.cp.heartbeat("onapulse-connector/0.2.0", null, {
        engines: ["postgresql", "mysql", "mssql", "mongodb"],
        mode: "outbound-polling",
        lastResult: result,
      });
    } catch (error) {
      this.failures++;
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Connector cycle failed (failure=${this.failures}): ${message}`);
      try {
        await this.cp.heartbeat("onapulse-connector/0.2.0", "CONNECTOR_CYCLE_FAILED", {
          engines: ["postgresql", "mysql", "mssql", "mongodb"],
          failures: this.failures,
        });
      } catch {}
    } finally {
      this.running = false;
    }
  }
}
