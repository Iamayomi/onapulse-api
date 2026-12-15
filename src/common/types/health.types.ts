export type HealthStatus = "healthy" | "unhealthy";

export interface HealthCheckResult {
  status: HealthStatus;
  latency_ms?: number;
  details?: Record<string, unknown>;
  error?: string;
}

export interface HealthMemory {
  rss: number;
  heapTotal: number;
  heapUsed: number;
  external: number;
}

export interface LivenessData {
  status: string;
  timestamp: string;
  uptime: number;
}

export interface ReadinessData {
  status: string;
  timestamp: string;
  checks: Record<string, HealthCheckResult>;
}

export interface HealthCheckData {
  status: HealthStatus;
  timestamp: string;
  uptime: number;
  checks: Record<string, HealthCheckResult>;
  memory: HealthMemory;
}
