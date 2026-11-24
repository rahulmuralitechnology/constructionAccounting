export type ServiceStatus = 'healthy' | 'unavailable';

export interface ServiceHealth {
  status: ServiceStatus;
  latencyMs?: number;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  services: Record<string, ServiceHealth>;
}
