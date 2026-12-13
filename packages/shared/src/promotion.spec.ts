import { describe, expect, it } from 'vitest';
import {
  canDecidePromotion,
  isPromotionOutdated,
  promotionCreateSchema,
  promotionListQuerySchema,
} from './promotion.ts';

describe('canDecidePromotion', () => {
  it('só reviewer, admin e owner decidem', () => {
    const user = { type: 'user' as const };
    expect(canDecidePromotion(user, 'viewer')).toBe(false);
    expect(canDecidePromotion(user, 'editor')).toBe(false);
    expect(canDecidePromotion(user, 'reviewer')).toBe(true);
    expect(canDecidePromotion(user, 'admin')).toBe(true);
    expect(canDecidePromotion(user, 'owner')).toBe(true);
    expect(canDecidePromotion(user, null)).toBe(false);
  });

  it('agente de IA nunca decide, nem com papel de owner (regra 3)', () => {
    expect(canDecidePromotion({ type: 'agent' }, 'owner')).toBe(false);
    expect(canDecidePromotion({ type: 'system' }, 'owner')).toBe(false);
  });
});

describe('isPromotionOutdated', () => {
  it('página ainda não publicada nunca está desatualizada', () => {
    expect(isPromotionOutdated(1, null)).toBe(false);
  });

  it('só uma revisão mais nova que a publicada pode ir para a Produção', () => {
    expect(isPromotionOutdated(3, 2)).toBe(false);
    expect(isPromotionOutdated(2, 2)).toBe(true);
    expect(isPromotionOutdated(1, 2)).toBe(true);
  });
});

describe('schemas', () => {
  it('mensagem é opcional e limitada', () => {
    expect(promotionCreateSchema.parse({})).toEqual({});
    expect(promotionCreateSchema.parse({ message: '  Corrige o roteiro  ' }).message).toBe(
      'Corrige o roteiro',
    );
    expect(promotionCreateSchema.safeParse({ message: 'x'.repeat(2001) }).success).toBe(false);
  });

  it('lista os abertos por padrão', () => {
    expect(promotionListQuerySchema.parse({}).status).toBe('open');
    expect(promotionListQuerySchema.safeParse({ status: 'merged' }).success).toBe(false);
  });
});
