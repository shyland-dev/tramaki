import { createHash } from 'node:crypto';
import type { GitErrorCode, GitRepositoryOption } from '@tramaki/shared';

/** Mudança num arquivo. `content` null apaga. */
export interface GitChange {
  path: string;
  content: string | Buffer | null;
  /** O arquivo já está na branch de destino (alguns provedores separam criar de alterar). */
  exists: boolean;
}

/** Arquivo numa listagem: o SHA do blob ou, se o provedor não informa, o tamanho em bytes. */
export type GitBlob = string | { size: number };

/**
 * Repositórios de uma conexão (ADR 0032). Interface pequena: cada provedor tem a sua e os testes usam
 * uma em memória. Falhas conhecidas saem como `GitError`.
 */
export interface GitHost {
  /** Repositórios que a conexão alcança. */
  repositories(): Promise<GitRepositoryOption[]>;
  /** Commit atual da branch. */
  head(repository: string, branch: string): Promise<string>;
  /**
   * Arquivos dentro de `directory` (vazio = raiz) num commit, pelo caminho completo. Diretório que não
   * existe = vazio.
   */
  files(repository: string, commit: string, directory: string): Promise<Map<string, GitBlob>>;
  read(repository: string, commit: string, path: string): Promise<Buffer | null>;
  /**
   * Um commit com todas as mudanças. Normal: em cima de `parent`, e `GitMovedError` se a branch andou.
   * `reset`: a branch (criada se preciso) passa a ser `parent` mais este commit.
   */
  commit(
    repository: string,
    input: {
      branch: string;
      parent: string;
      message: string;
      changes: GitChange[];
      reset: boolean;
    },
  ): Promise<{ url: string }>;
  /** Abre o PR da branch ou atualiza o que já está aberto. */
  pull(
    repository: string,
    input: { branch: string; base: string; title: string; body: string },
  ): Promise<{ url: string }>;
  /** Fecha o PR aberto da branch, se houver: o destino já está igual ao Publicado. */
  closePull(repository: string, branch: string, base: string): Promise<void>;
}

export class GitError extends Error {
  constructor(
    readonly code: GitErrorCode,
    readonly detail: string | null = null,
  ) {
    super(detail ? `${code}: ${detail}` : code);
  }
}

/** Alguém enviou um commit para a branch entre a leitura e a escrita: refazer a partir do novo. */
export class GitMovedError extends Error {}

/** SHA-1 que o Git dá ao conteúdo: compara com o repositório sem baixar o arquivo. */
export function blobSha(content: string | Buffer): string {
  const body = typeof content === 'string' ? Buffer.from(content) : content;
  return createHash('sha1').update(`blob ${body.length}\0`).update(body).digest('hex');
}
