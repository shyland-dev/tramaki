import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Tokenizer } from '@huggingface/tokenizers';
import { schema } from '@tramaki/db';
import type { InferenceSession } from 'onnxruntime-node';

/** O modelo foi treinado com até 128 tokens (max_seq_length do sentence-transformers); o resto é cortado. */
const MAX_TOKENS = 128;
const { EMBEDDING_DIMENSIONS } = schema;
/** Modelo e revisão (scripts/download-model.mjs). Entra no hash do índice: trocar de modelo reindexa. */
export const EMBEDDING_MODEL = 'paraphrase-multilingual-MiniLM-L12-v2@2c4055b';
const FILES = ['model.onnx', 'tokenizer.json', 'tokenizer_config.json'];

/**
 * Embeddings do paraphrase-multilingual-MiniLM-L12-v2 (ADR 0027) com o onnxruntime nativo: tokeniza,
 * roda o modelo e faz a média dos tokens (mean pooling), normalizada, como o sentence-transformers.
 * A pergunta e os trechos usam o mesmo caminho. O modelo só é carregado no primeiro uso, e uma execução por vez
 * (a indexação e as buscas dividem o mesmo processo; isso limita o pico de memória).
 */
export class Embedder {
  private loading?: Promise<{ session: InferenceSession; tokenizer: Tokenizer }>;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly dir: string) {}

  /** Os arquivos do modelo existem na pasta configurada. */
  available(): boolean {
    return FILES.every((file) => existsSync(join(this.dir, file)));
  }

  query(text: string): Promise<Float32Array> {
    return this.embed([text]).then(([vector]) => vector!);
  }

  passages(texts: string[]): Promise<Float32Array[]> {
    return this.embed(texts);
  }

  private embed(texts: string[]): Promise<Float32Array[]> {
    const run = this.queue.then(() => this.run(texts));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private load() {
    this.loading ??= (async () => {
      // O onnxruntime para Linux manda telemetria à Microsoft se essa variável não estiver definida.
      process.env['ORT_DISABLE_TELEMETRY'] ??= '1';
      // Import dinâmico: com a busca semântica desligada, a lib nativa nem é carregada.
      const ort = await import('onnxruntime-node');
      const [session, json, config] = await Promise.all([
        // 2 threads e sem a arena de memória: o pico fica ~350 MB menor e a velocidade quase não muda.
        ort.InferenceSession.create(join(this.dir, 'model.onnx'), {
          intraOpNumThreads: 2,
          interOpNumThreads: 1,
          enableCpuMemArena: false,
        }),
        readFile(join(this.dir, 'tokenizer.json'), 'utf8'),
        readFile(join(this.dir, 'tokenizer_config.json'), 'utf8'),
      ]);
      return { session, tokenizer: new Tokenizer(JSON.parse(json), JSON.parse(config)) };
    })();
    return this.loading;
  }

  private async run(texts: string[]): Promise<Float32Array[]> {
    if (!texts.length) return [];
    const { session, tokenizer } = await this.load();
    const { Tensor } = await import('onnxruntime-node');
    const encoded = texts.map((text): number[] => {
      const ids: number[] = tokenizer.encode(text).ids;
      // Corta mantendo o token final (</s>), como o tokenizer do modelo faz com truncation.
      return ids.length > MAX_TOKENS ? [...ids.slice(0, MAX_TOKENS - 1), ids.at(-1)!] : ids;
    });
    const length = Math.max(...encoded.map((ids) => ids.length));
    const size = texts.length * length;
    const inputIds = new BigInt64Array(size);
    const mask = new BigInt64Array(size);
    encoded.forEach((ids, row) =>
      ids.forEach((id, column) => {
        inputIds[row * length + column] = BigInt(id);
        mask[row * length + column] = 1n;
      }),
    );
    const shape = [texts.length, length];
    const feeds: Record<string, InstanceType<typeof Tensor>> = {
      input_ids: new Tensor('int64', inputIds, shape),
      attention_mask: new Tensor('int64', mask, shape),
    };
    if (session.inputNames.includes('token_type_ids'))
      feeds['token_type_ids'] = new Tensor('int64', new BigInt64Array(size), shape);
    const output = await session.run(feeds);
    const hidden = output['last_hidden_state']!.data as Float32Array;
    return encoded.map((ids, row) => {
      const vector = new Float32Array(EMBEDDING_DIMENSIONS);
      for (let token = 0; token < ids.length; token++) {
        const offset = (row * length + token) * EMBEDDING_DIMENSIONS;
        for (let k = 0; k < EMBEDDING_DIMENSIONS; k++) vector[k]! += hidden[offset + k]!;
      }
      let norm = 0;
      for (let k = 0; k < EMBEDDING_DIMENSIONS; k++) {
        vector[k]! /= ids.length;
        norm += vector[k]! * vector[k]!;
      }
      norm = Math.sqrt(norm) || 1;
      for (let k = 0; k < EMBEDDING_DIMENSIONS; k++) vector[k]! /= norm;
      return vector;
    });
  }
}

/** Embedder conforme o ambiente: null com `SEMANTIC_SEARCH=false` ou sem os arquivos do modelo. */
export function createEmbedder(
  env: { SEMANTIC_SEARCH: boolean; SEMANTIC_MODEL_DIR: string },
  warn: (message: string) => void = console.warn,
): Embedder | null {
  if (!env.SEMANTIC_SEARCH) return null;
  const embedder = new Embedder(env.SEMANTIC_MODEL_DIR);
  if (embedder.available()) return embedder;
  warn(
    `Busca semântica desligada: modelo não encontrado em ${env.SEMANTIC_MODEL_DIR} ` +
      '(rode pnpm --filter @tramaki/server model:download ou defina SEMANTIC_SEARCH=false).',
  );
  return null;
}
