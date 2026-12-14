import { All, Controller, Req, Res } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { McpService } from './mcp.service.js';

/**
 * Endpoint MCP em `/mcp` (fora do prefixo `/api`). A sessão do web não vale aqui: o acesso é
 * pelo token OAuth (Bearer), validado no McpService.
 */
@Controller('mcp')
@AllowAnonymous()
export class McpController {
  constructor(private readonly mcp: McpService) {}

  @All()
  async handle(@Req() req: ExpressRequest, @Res() res: ExpressResponse): Promise<void> {
    if (!this.mcp.resource) {
      res.status(404).json({ message: 'MCP desligado: o Tramaki precisa de HTTPS (PUBLIC_URL).' });
      return;
    }
    // Proteção contra DNS rebinding (spec MCP): browser de outra origem não entra.
    const origin = req.headers.origin;
    if (origin && origin !== this.mcp.origin) {
      res.status(403).json({ message: 'Origem não permitida.' });
      return;
    }
    await send(res, await this.mcp.fetch(toFetchRequest(req, this.mcp.resource)));
  }
}

/** Express → Request do fetch. O body já chega em JSON (body parser do AuthModule). */
function toFetchRequest(req: ExpressRequest, resource: string): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    for (const item of [value].flat()) headers.append(name, item);
  }
  // O body foi relido em JSON; o tamanho original não vale mais.
  headers.delete('content-length');
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD' && req.body !== undefined;
  return new Request(resource, {
    method: req.method,
    headers,
    body: hasBody ? JSON.stringify(req.body) : undefined,
  });
}

async function send(res: ExpressResponse, response: Response): Promise<void> {
  res.status(response.status);
  response.headers.forEach((value, name) => res.setHeader(name, value));
  res.end(Buffer.from(await response.arrayBuffer()));
}
