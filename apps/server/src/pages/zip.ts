import { inflateRawSync } from 'node:zlib';

/** Arquivo de dentro do zip. `read()` descompacta só quando chamado. */
export interface ZipEntry {
  path: string;
  read(limit?: number): Buffer;
}

export class ZipError extends Error {}

const END_OF_CENTRAL_DIR = 0x06054b50;
const CENTRAL_FILE = 0x02014b50;
const LOCAL_FILE = 0x04034b50;
/** Teto do que um arquivo descompactado pode ocupar (proteção contra zip bomb). */
export const MAX_ZIP_ENTRY_BYTES = 200 * 1024 * 1024;

/**
 * Leitor mínimo de zip (sem dependência): diretório central, arquivos guardados (método 0) ou com
 * deflate (método 8). Sem zip64 nem criptografia, que o export do Notion não usa.
 */
export function readZip(buffer: Buffer): ZipEntry[] {
  const end = findEndOfCentralDir(buffer);
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== CENTRAL_FILE)
      throw new ZipError('Zip corrompido.');
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const size = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    // Bit 11: nome em UTF-8. Sem ele, o Notion usa UTF-8 mesmo assim; latin1 seria pior.
    const path = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    offset += 46 + nameLength + extraLength + commentLength;
    if (path.endsWith('/')) continue;
    if (flags & 1) throw new ZipError('Zip com senha não é aceito.');
    entries.push({
      path,
      read: (limit = MAX_ZIP_ENTRY_BYTES) => {
        if (buffer.readUInt32LE(localOffset) !== LOCAL_FILE) throw new ZipError('Zip corrompido.');
        const start =
          localOffset +
          30 +
          buffer.readUInt16LE(localOffset + 26) +
          buffer.readUInt16LE(localOffset + 28);
        const data = buffer.subarray(start, start + compressedSize);
        if ((method === 0 ? compressedSize : size) > limit)
          throw new ZipError(`"${path}" é grande demais.`);
        if (method === 0) return data;
        if (method !== 8) throw new ZipError(`Compressão não suportada em "${path}".`);
        return inflateRawSync(data, { maxOutputLength: limit });
      },
    });
  }
  return entries;
}

function findEndOfCentralDir(buffer: Buffer): number {
  // O registro final tem 22 bytes mais um comentário de até 64 KB.
  if (buffer.length < 22) throw new ZipError('O arquivo não é um zip.');
  const min = Math.max(0, buffer.length - 22 - 0xffff);
  for (let i = buffer.length - 22; i >= min; i--) {
    if (buffer.readUInt32LE(i) === END_OF_CENTRAL_DIR) return i;
  }
  throw new ZipError('O arquivo não é um zip.');
}
