import { PayloadTooLargeException } from '@nestjs/common';
import type { Request } from 'express';

/** Lê o corpo cru (o body parser só trata JSON), parando no limite. */
export async function readBody(request: Request, limit: number, tooLarge: string): Promise<Buffer> {
  if (Number(request.headers['content-length'] ?? 0) > limit)
    throw new PayloadTooLargeException(tooLarge);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new PayloadTooLargeException(tooLarge);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
