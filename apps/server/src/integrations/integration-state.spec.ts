import { describe, expect, it } from 'vitest';
import { readState, signState, STATE_TTL_MS } from './integration-state.js';

const secret = 'x'.repeat(64);
const state = { workspaceId: 'w1', userId: 'u1' };

describe('state da instalação', () => {
  it('volta igual quando íntegro e no prazo', () => {
    const value = signState(secret, state, 1_000);
    expect(readState(secret, value, 2_000)).toEqual({ ...state, expired: false });
  });

  it('marca como vencido depois do prazo', () => {
    const value = signState(secret, state, 1_000);
    expect(readState(secret, value, 1_000 + STATE_TTL_MS + 1)?.expired).toBe(true);
  });

  it('recusa state adulterado ou assinado com outro segredo', () => {
    const value = signState(secret, state);
    const [data, signature] = value.split('.');
    const forged = Buffer.from(JSON.stringify({ ...state, workspaceId: 'w2', exp: 9e15 })).toString(
      'base64url',
    );
    expect(readState(secret, `${forged}.${signature}`)).toBeNull();
    expect(readState('y'.repeat(64), value)).toBeNull();
    expect(readState(secret, data!)).toBeNull();
  });
});
