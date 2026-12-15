import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

export type ConnectorWork = {
  connectorId: string;
  organizationId: string;
  dataSource: { id: string; engine: string; host: string|null; port: number|null; database_name: string|null; tls_mode: string; status: string; source_config: any };
  selection: { selectedTables: any[]; sensitiveFields: any[]; configVersion: number; schemaHash?: string | null };
  checkpoints: Array<{ streamKey: string; checkpoint: any; status: string }>;
  instructions: { mode: string; requiresSnapshot: boolean; supportsCdc: boolean };
};

@Injectable()
export class ConnectorControlPlaneClient {
  private readonly baseUrl: string;
  private readonly connectorId: string;
  private readonly connectorCredential: string;

  constructor(config: ConfigService) {
    this.baseUrl = (config.get<string>("CONTROL_PLANE_URL") || "http://127.0.0.1:3000/api/v1").replace(/\/$/, "");
    this.connectorId = config.get<string>("CONNECTOR_ID") || "";
    this.connectorCredential = config.get<string>("CONNECTOR_CREDENTIAL") || "";
  }

  getId() { return this.connectorId; }
  getCredential() { return this.connectorCredential; }

  assertConfigured() {
    const missing: string[] = [];
    if (!this.baseUrl) missing.push("CONTROL_PLANE_URL");
    if (!this.connectorId) missing.push("CONNECTOR_ID");
    if (!this.connectorCredential) missing.push("CONNECTOR_CREDENTIAL");
    if (!process.env.SOURCE_CREDENTIAL) missing.push("SOURCE_CREDENTIAL");
    if (missing.length) {
      throw new Error(`Connector runtime is not configured. Missing env: ${missing.join(", ")}`);
    }
  }

  private async post(path: string, body: any) {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${JSON.stringify(json).slice(0, 500)}`);
    return json;
  }

  async heartbeat(agentVersion: string, lastErrorCode?: string | null, capabilities?: Record<string, unknown>) {
    return this.post(`/connectors/${this.connectorId}/heartbeat`, {
      connectorCredential: this.connectorCredential,
      agentVersion,
      lastErrorCode: lastErrorCode ?? null,
      capabilities: capabilities ?? {},
    });
  }

  async getWork(): Promise<ConnectorWork> {
    const json = await this.post(`/connectors/${this.connectorId}/work`, { connectorCredential: this.connectorCredential });
    return json.data.work as ConnectorWork;
  }

  async reportDiscovery(discoveredSchema: unknown[]) {
    return this.post(`/connectors/${this.connectorId}/discovery`, {
      connectorCredential: this.connectorCredential,
      discoveredSchema,
    });
  }

  async ingest(input: { streamKey: string; kind: "snapshot"|"cdc"|"discovery"; checkpoint: Record<string, unknown>; events: any[] }) {
    return this.post(`/connectors/${this.connectorId}/events`, {
      connectorCredential: this.connectorCredential,
      ...input,
    });
  }
}
