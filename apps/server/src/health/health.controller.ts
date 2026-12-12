import { Controller, Get } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import type { HealthResponse } from '@tramaki/shared';

// Público: usado por health checks de container e proxy.
@AllowAnonymous()
@Controller('health')
export class HealthController {
  @Get()
  check(): HealthResponse {
    return { status: 'ok', service: 'server' };
  }
}
