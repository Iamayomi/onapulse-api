import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { StructuredLogger } from "@/common/logging/structured-logger";

@Injectable()
export class ClickHouseService {
  private readonly logger = new StructuredLogger(ClickHouseService.name);
  private client: any = null;
  private initPromise: Promise<any> | null = null;

  constructor(private readonly config: ConfigService) {}

  isEnabled(): boolean {
    return !!(this.config.get<string>("CLICKHOUSE_URL") || this.config.get<string>("CLICKHOUSE_HOST"));
  }

  private async getClient(): Promise<any | null> {
    if (!this.isEnabled()) return null;
    if (this.client) return this.client;
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.init();
    this.client = await this.initPromise;
    return this.client;
  }

  private async init(): Promise<any | null> {
    try {
      // @ts-ignore - optional dependency
      const mod = await import("@clickhouse/client");
      const url = this.config.get<string>("CLICKHOUSE_URL") || `http://${this.config.get<string>("CLICKHOUSE_HOST") || "localhost"}:8123`;
      const client = mod.createClient({
        url,
        username: this.config.get<string>("CLICKHOUSE_USER") || "default",
        password: this.config.get<string>("CLICKHOUSE_PASSWORD") || "",
        database: this.config.get<string>("CLICKHOUSE_DATABASE") || "onapulse",
        request_timeout: 10000,
      });
      await this.ensureSchema(client);
      this.logger.info("ClickHouse client initialized");
      return client;
    } catch (error) {
      this.logger.warn("ClickHouse unavailable; sink disabled", { error: error instanceof Error ? error.message : String(error) });
      return null;
    }
  }

  private async ensureSchema(client: any): Promise<void> {
    const db = this.config.get<string>("CLICKHOUSE_DATABASE") || "onapulse";
    await client.command({ query: `CREATE DATABASE IF NOT EXISTS ${db}` });
    await client.command({ query: `
      CREATE TABLE IF NOT EXISTS ${db}.ingested_events (
        organization_id String,
        data_source_id String,
        event_id String,
        contract_version UInt32 DEFAULT 1,
        source_position String DEFAULT '',
        table_name String,
        op String,
        schema_version String,
        source_event_time Nullable(DateTime64(3)),
        accepted_at DateTime64(3),
        payload_json String,
        mapped_payload_json String
      ) ENGINE = ReplacingMergeTree(accepted_at)
      ORDER BY (organization_id, data_source_id, event_id)
    ` });
    await client.command({ query: `ALTER TABLE ${db}.ingested_events ADD COLUMN IF NOT EXISTS contract_version UInt32 DEFAULT 1` });
    await client.command({ query: `ALTER TABLE ${db}.ingested_events ADD COLUMN IF NOT EXISTS source_position String DEFAULT ''` });
    await client.command({ query: `
      CREATE TABLE IF NOT EXISTS ${db}.current_state (
        organization_id String,
        data_source_id String,
        table_name String,
        record_key String,
        schema_version String,
        is_deleted UInt8,
        source_event_time Nullable(DateTime64(3)),
        updated_at DateTime64(3),
        payload_json String
      ) ENGINE = ReplacingMergeTree(updated_at)
      ORDER BY (organization_id, data_source_id, table_name, record_key)
    ` });
  }

  async insertEvents(rows: Array<Record<string, unknown>>): Promise<boolean> {
    const client = await this.getClient();
    if (!client || rows.length === 0) return false;
    try {
      await client.insert({ table: "ingested_events", values: rows, format: "JSONEachRow" });
      return true;
    } catch (error) {
      this.logger.warn("ClickHouse event insert failed", { error: error instanceof Error ? error.message : String(error) });
      return false;
    }
  }

  async insertCurrentState(rows: Array<Record<string, unknown>>): Promise<boolean> {
    const client = await this.getClient();
    if (!client || rows.length === 0) return false;
    try {
      await client.insert({ table: "current_state", values: rows, format: "JSONEachRow" });
      return true;
    } catch (error) {
      this.logger.warn("ClickHouse current_state insert failed", { error: error instanceof Error ? error.message : String(error) });
      return false;
    }
  }
}
