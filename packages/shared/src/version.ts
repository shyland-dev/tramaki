// Versão do Tramaki e aviso de release nova (issue #112).

/** Release mais nova publicada no repositório, quando é mais nova que a instalada. */
export interface UpdateInfo {
  /** Versão que roda no server (ex.: 0.1.0, ou 0.1.0-rc.1-12-gabc1234 num build entre tags). */
  current: string;
  latest: { version: string; url: string; publishedAt: string } | null;
}

interface Parsed {
  core: [number, number, number];
  pre: string[];
}

/**
 * Lê `vX.Y.Z[-pre]`. O sufixo do `git describe` (`-12-gabc1234`, commits depois da tag) é ignorado:
 * um build entre tags conta como a tag de base. `null` se não for uma versão (ex.: `dev`).
 */
export function parseVersion(value: string): Parsed | null {
  const tag = value.trim().replace(/-\d+-g[0-9a-f]+$/, '');
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(tag);
  if (!match) return null;
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    pre: match[4] ? match[4].split('.') : [],
  };
}

/** Compara pelo SemVer: negativo se `a` < `b`, 0 se iguais, positivo se `a` > `b`. */
export function compareVersions(a: Parsed, b: Parsed): number {
  for (let i = 0; i < 3; i++) if (a.core[i] !== b.core[i]) return a.core[i]! - b.core[i]!;
  // Sem pré-release é maior que com pré-release (1.0.0 > 1.0.0-rc.1).
  if (!a.pre.length || !b.pre.length) return b.pre.length - a.pre.length;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i];
    const y = b.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const nx = /^\d+$/.test(x) ? Number(x) : null;
    const ny = /^\d+$/.test(y) ? Number(y) : null;
    if (nx !== null && ny !== null) return nx - ny;
    if (nx !== null) return -1;
    if (ny !== null) return 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

/** A release `latest` é mais nova que a versão instalada? Falso se alguma não for versão. */
export function isNewerVersion(latest: string, current: string): boolean {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  return Boolean(a && b && compareVersions(a, b) > 0);
}
