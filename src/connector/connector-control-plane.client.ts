import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { HttpService } from "@nestjs/axios";
import { firstValueFrom } from "rxjs";
import { ConnectorControlPlanePath, ConnectorEnvKey } from "@/common/enums";

const CONNECTOR_DEFAULT_BASE_URL = "http://127.0.0.1:3000/api/v1" as const;
const CONNECTOR_DEFAULT_VERSION = "onapulse-connector/0.2.0" as const;
const CONNECTOR_REQUEST_TIMEOUT_MS = 15_000 as const;
const CONNECTOR_JSON_CONTENT_TYPE = "application/json" as const;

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
    this.baseUrl = (this.config.get<string>(ConnectorEnvKey.CONTROL_PLANE_URL) || CONNECTOR_DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.connectorId = this.config.get<string>(ConnectorEnvKey.CONNECTOR_ID) || "";
    this.connectorCredential = this.config.get<string>(ConnectorEnvKey.CONNECTOR_CREDENTIAL) || "";
  }

  getId() {
    return this.connectorId;
  }

  getCredential() {
    return this.connectorCredential;
  }

  assertConfigured() {
    const missing: string[] = [];
    if (!this.baseUrl) missing.push(ConnectorEnvKey.CONTROL_PLANE_URL);
    if (!this.connectorId) missing.push(ConnectorEnvKey.CONNECTOR_ID);
    if (!this.connectorCredential) missing.push(ConnectorEnvKey.CONNECTOR_CREDENTIAL);
    if (!this.config.get<string>(ConnectorEnvKey.SOURCE_CREDENTIAL)) missing.push(ConnectorEnvKey.SOURCE_CREDENTIAL);
    if (missing.length) {
      throw new Error(`Connector runtime is not configured. Missing env: ${missing.join(", ")}`);
    }
  }

  private async post<T = unknown>(path: string, body: Record<string, unknown>): Promise<T> {
    try {
      const res = await firstValueFrom(
        this.http.post<T>(`${this.baseUrl}${path}`, {
          connectorCredential: this.connectorCredential,
          ...body,
        }, {
          headers: { "content-type": CONNECTOR_JSON_CONTENT_TYPE },
          timeout: CONNECTOR_REQUEST_TIMEOUT_MS,
        }),
      );
      return res.data;
    } catch (error: unknown) {
      const err = error as { response?: { data?: { error?: { message?: string }; message?: string } }; message?: string };
      const data = err?.response?.data;
      const msg = data?.error?.message || data?.message || err?.message || "Control plane request failed";
      throw new Error(String(msg));
    }
  }

  async heartbeat(version = CONNECTOR_DEFAULT_VERSION, safeErrorCode?: string | null, meta: Record<string, unknown> = {}) {
    return this.post(`/connectors/${this.connectorId}${ConnectorControlPlanePath.HEARTBEAT}`, { version, safeErrorCode, meta });
  }

  async getWork(): Promise<ConnectorWork> {
    const res = await this.post<{ data?: { work?: ConnectorWork } }>(`/connectors/${this.connectorId}${ConnectorControlPlanePath.WORK}`, {});
    return res?.data?.work as ConnectorWork;
  }

  async reportDiscovery(discoveredSchema: unknown[]) {
    return this.post(`/connectors/${this.connectorId}${ConnectorControlPlanePath.DISCOVERY}`, { discoveredSchema });
  }

  async ingest(input: { streamKey: string; kind: "snapshot" | "cdc"; checkpoint?: unknown; events: unknown[] }) {
    return this.post(`/connectors/${this.connectorId}${ConnectorControlPlanePath.EVENTS}`, input);
  }
}
