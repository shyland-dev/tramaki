// Baixa o modelo de embeddings da busca semântica (ADR 0027): paraphrase-multilingual-MiniLM-L12-v2
// (Apache-2.0), versão ONNX quantizada (int8) publicada em Xenova/paraphrase-multilingual-MiniLM-L12-v2. Revisão e sha256 fixos: o build
// da imagem e o CI baixam sempre os mesmos bytes, e um arquivo trocado no caminho para o build.
//
// Uso: node scripts/download-model.mjs [pasta]   (padrão: models/paraphrase-multilingual-minilm)
// Arquivos já baixados e com o sha256 certo não são baixados de novo.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const REPO = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
const REVISION = '2c4055b12046f11709e9df2c122e59ffbdc2f900';
const FILES = [
  {
    from: 'onnx/model_quantized.onnx',
    to: 'model.onnx',
    sha256: '66fc00f5f29afcaff34092e1bdd20008ca3918265a82fb9695a551e510cc4ebc',
  },
  {
    from: 'tokenizer.json',
    to: 'tokenizer.json',
    sha256: 'b60b6b43406a48bf3638526314f3d232d97058bc93472ff2de930d43686fa441',
  },
  {
    from: 'tokenizer_config.json',
    to: 'tokenizer_config.json',
    sha256: '3f5961b9ac86288cccdb97f32fb848d6187c78e1603958c53f3ea1f296b7d8a2',
  },
];

const dir = process.argv[2] ?? 'models/paraphrase-multilingual-minilm';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

await mkdir(dir, { recursive: true });
for (const file of FILES) {
  const target = join(dir, file.to);
  if (existsSync(target) && sha256(await readFile(target)) === file.sha256) {
    console.log(`ok  ${file.to}`);
    continue;
  }
  const url = `https://huggingface.co/${REPO}/resolve/${REVISION}/${file.from}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Falha ao baixar ${url}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const got = sha256(bytes);
  if (got !== file.sha256) throw new Error(`sha256 diferente em ${file.from}: ${got}`);
  // Grava com outro nome e renomeia: um download interrompido não deixa arquivo pela metade.
  await writeFile(`${target}.part`, bytes);
  await rename(`${target}.part`, target);
  console.log(`baixado  ${file.to} (${(bytes.length / 1e6).toFixed(1)} MB)`);
}
