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
    const interval = Number(this.config.get<string>("CONNECTOR_POLL_MS") || 10000);
    this.timer = setInterval(() => void this.tick(), interval);
  }

  async onModuleDestroy() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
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
      await this.cp.heartbeat("onapulse-connector/0.2.0", null, {
        engines: ["postgresql", "mysql", "mssql", "mongodb"],
        mode: "outbound-polling",
        lastResult: result,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Connector cycle failed: ${message}`);
      try {
        await this.cp.heartbeat("onapulse-connector/0.2.0", "CONNECTOR_CYCLE_FAILED", {
          engines: ["postgresql", "mysql", "mssql", "mongodb"],
        });
      } catch {}
    } finally {
      this.running = false;
    }
  }
}
