// Contrato do endpoint de health check, usado pelo server e por quem o consome.
export type HealthStatus = 'ok';

export interface HealthResponse {
  status: HealthStatus;
  service: string;
}
