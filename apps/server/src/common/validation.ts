import { BadRequestException, ConflictException } from '@nestjs/common';
import type { z } from 'zod';

/** Valida o corpo com um schema Zod do @tramaki/shared; erro vira 400 com as mensagens. */
export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    throw new BadRequestException(result.error.issues.map((issue) => issue.message));
  }
  return result.data;
}

/** Violação de índice único do Postgres (23505) vira 409; o resto segue adiante. */
export function rethrowUniqueViolation(error: unknown, message: string): never {
  const code =
    (error as { code?: string }).code ?? (error as { cause?: { code?: string } }).cause?.code;
  if (code === '23505') throw new ConflictException(message);
  throw error;
}
