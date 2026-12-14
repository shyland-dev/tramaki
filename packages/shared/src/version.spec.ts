import { describe, expect, it } from 'vitest';
import { isNewerVersion, parseVersion } from './version.ts';

describe('versão', () => {
  it('lê tag, pré-release e o sufixo do git describe', () => {
    expect(parseVersion('v1.2.3')).toEqual({ core: [1, 2, 3], pre: [] });
    expect(parseVersion('0.1.0-rc.1')).toEqual({ core: [0, 1, 0], pre: ['rc', '1'] });
    expect(parseVersion('0.1.0-rc.1-12-gabc1234')).toEqual({ core: [0, 1, 0], pre: ['rc', '1'] });
    expect(parseVersion('0.2.0-5-g0a1b2c3')).toEqual({ core: [0, 2, 0], pre: [] });
    expect(parseVersion('dev')).toBeNull();
  });

  it('compara pelo SemVer', () => {
    expect(isNewerVersion('0.1.0', '0.1.0-rc.1')).toBe(true);
    expect(isNewerVersion('0.1.0-rc.2', '0.1.0-rc.1-30-gabc1234')).toBe(true);
    expect(isNewerVersion('0.1.10', '0.1.9')).toBe(true);
    expect(isNewerVersion('1.0.0', '0.9.9')).toBe(true);
    expect(isNewerVersion('0.1.0', '0.1.0')).toBe(false);
    expect(isNewerVersion('0.1.0', '0.1.0-4-gabc1234')).toBe(false);
    expect(isNewerVersion('0.1.0-rc.1', '0.1.0')).toBe(false);
    expect(isNewerVersion('0.2.0', 'dev')).toBe(false);
  });
});
