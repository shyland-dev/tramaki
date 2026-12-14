import { Controller, Get } from '@nestjs/common';
import type { UpdateInfo } from '@tramaki/shared';
import { UpdatesService } from './updates.service.js';

/** Versão do server e release nova, se houver (rodapé do app). Exige sessão. */
@Controller('updates')
export class UpdatesController {
  constructor(private readonly updates: UpdatesService) {}

  @Get()
  info(): Promise<UpdateInfo> {
    return this.updates.info();
  }
}
