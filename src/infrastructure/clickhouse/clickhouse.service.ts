import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createClient, type ClickHouseClient } from "@clickhouse/client";
import { ClickHouseTable } from "@/common/enums";
import { StructuredLogger } from "@/common/logging/structured-logger";
import type { ClickHouseConfig, EnvironmentConfig } from "@/config";

@Injectable()
export class ClickHouseService {
  private readonly logger = new StructuredLogger(ClickHouseService.name);
  private client: ClickHouseClient | null = null;
  private initPromise: Promise<ClickHouseClient | null> | null = null;
  private readonly clickhouse: ClickHouseConfig;

  constructor(private readonly config: ConfigService<EnvironmentConfig, true>) {
    this.clickhouse = this.config.get<ClickHouseConfig>("clickhouse", { infer: true });
  }

  isEnabled(): boolean {
    return this.clickhouse.enabled;
  }

  private async getClient(): Promise<ClickHouseClient | null> {
    if (!this.isEnabled()) return null;
    if (this.client) return this.client;
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.init();
    this.client = await this.initPromise;
    return this.client;
  }

  private async init(): Promise<ClickHouseClient | null> {
    try {
      const url = this.clickhouse.url || `http://${this.clickhouse.host}:${this.clickhouse.port}`;

      const client = createClient({
        url,
        username: this.clickhouse.username,
        password: this.clickhouse.password,
        database: this.clickhouse.database,
        request_timeout: this.clickhouse.request_timeout_ms,
      });

      await this.ensureSchema(client);
      this.logger.info("ClickHouse client initialized", { database: this.clickhouse.database });
      return client;
    } catch (error) {
      this.logger.warn("ClickHouse unavailable; sink disabled", {
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  private async ensureSchema(client: ClickHouseClient): Promise<void> {
    const db = this.clickhouse.database;
    const ingestedEventsTable = `${db}.${ClickHouseTable.INGESTED_EVENTS}`;
    const currentStateTable = `${db}.${ClickHouseTable.CURRENT_STATE}`;

    await client.command({ query: `CREATE DATABASE IF NOT EXISTS ${db}` });
    await client.command({
      query: `
      CREATE TABLE IF NOT EXISTS ${ingestedEventsTable} (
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
    `,
    });
    await client.command({
      query: `ALTER TABLE ${ingestedEventsTable} ADD COLUMN IF NOT EXISTS contract_version UInt32 DEFAULT 1`,
    });
    await client.command({
      query: `ALTER TABLE ${ingestedEventsTable} ADD COLUMN IF NOT EXISTS source_position String DEFAULT ''`,
    });
    await client.command({
      query: `
      CREATE TABLE IF NOT EXISTS ${currentStateTable} (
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
    `,
    });
  }

  async insertEvents(rows: Array<Record<string, unknown>>): Promise<boolean> {
    return this.insertRows(ClickHouseTable.INGESTED_EVENTS, rows);
  }

  async insertCurrentState(rows: Array<Record<string, unknown>>): Promise<boolean> {
    return this.insertRows(ClickHouseTable.CURRENT_STATE, rows);
  }

  private async insertRows(table: ClickHouseTable, rows: Array<Record<string, unknown>>): Promise<boolean> {
    const client = await this.getClient();
    if (!client || rows.length === 0) return false;
    try {
      await client.insert({ table, values: rows, format: "JSONEachRow" });
      return true;
    } catch (error) {
      this.logger.warn("ClickHouse insert failed", {
        table,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }
}
