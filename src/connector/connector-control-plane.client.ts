import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { HttpService } from "@nestjs/axios";
import { firstValueFrom } from "rxjs";

export type ConnectorWork = {
  connectorId: string;
  organizationId: string;
  dataSource: {
    id: string;
    engine: string;
    host: string | null;
    port: number | null;
    database_name: string | null;
    tls_mode: string;
    status: string;
    source_config: any;
  };
  selection: { selectedTables: any[]; sensitiveFields: any[]; configVersion: number; schemaHash?: string | null };
  checkpoints: Array<{ streamKey: string; checkpoint: any; status: string }>;
  instructions: { mode: string; requiresSnapshot: boolean; supportsCdc: boolean };
};

@Injectable()
export class ConnectorControlPlaneClient {
  private readonly baseUrl: string;
  private readonly connectorId: string;
  private readonly connectorCredential: string;

  constructor(
    private readonly config: ConfigService,
    private readonly http: HttpService,
  ) {
    this.baseUrl = (this.config.get<string>("CONTROL_PLANE_URL") || "http://127.0.0.1:3000/api/v1").replace(/\/+$/, "");
    this.connectorId = this.config.get<string>("CONNECTOR_ID") || "";
    this.connectorCredential = this.config.get<string>("CONNECTOR_CREDENTIAL") || "";
  }

  getId() {
    return this.connectorId;
  }

  getCredential() {
    return this.connectorCredential;
  }

  assertConfigured() {
    const missing: string[] = [];
    if (!this.baseUrl) missing.push("CONTROL_PLANE_URL");
    if (!this.connectorId) missing.push("CONNECTOR_ID");
    if (!this.connectorCredential) missing.push("CONNECTOR_CREDENTIAL");
    if (!this.config.get<string>("SOURCE_CREDENTIAL")) missing.push("SOURCE_CREDENTIAL");
    if (missing.length) {
      throw new Error(`Connector runtime is not configured. Missing env: ${missing.join(", ")}`);
    }
  }

  private async post<T = any>(path: string, body: Record<string, unknown>): Promise<T> {
    try {
      const res = await firstValueFrom(
        this.http.post(`${this.baseUrl}${path}`, {
          connectorCredential: this.connectorCredential,
          ...body,
        }, {
          headers: { "content-type": "application/json" },
          timeout: 15000,
        }),
      );
      return res.data as T;
    } catch (error: any) {
      const data = error?.response?.data;
      const msg = data?.error?.message || data?.message || error?.message || "Control plane request failed";
      throw new Error(String(msg));
    }
  }

  async heartbeat(version = "0.1.0", safeErrorCode?: string | null, meta: Record<string, unknown> = {}) {
    return this.post(`/connectors/${this.connectorId}/heartbeat`, { version, safeErrorCode, meta });
  }

  async getWork(): Promise<ConnectorWork> {
    const res = await this.post<{ data?: { work?: ConnectorWork } }>(`/connectors/${this.connectorId}/work`, {});
    return res?.data?.work as ConnectorWork;
  }

  async reportDiscovery(discoveredSchema: any[]) {
    return this.post(`/connectors/${this.connectorId}/discovery`, { discoveredSchema });
  }

  async ingest(input: { streamKey: string; kind: "snapshot" | "cdc"; checkpoint?: any; events: any[] }) {
    return this.post(`/connectors/${this.connectorId}/events`, input);
  }
}
