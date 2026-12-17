import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, schema, type Db } from '@tramaki/db';
import { ATTACHMENT_NAME_MAX, type AttachmentInfo } from '@tramaki/shared';
import { DB } from '../db/db.token.js';
import { blobSha } from '../git/git-host.js';
import { imageType } from './image-type.js';

const { attachment } = schema;
const META = {
  id: attachment.id,
  workspaceId: attachment.workspaceId,
  pageId: attachment.pageId,
  name: attachment.name,
  type: attachment.type,
  size: attachment.size,
  blobSha: attachment.blobSha,
};

/** Anexo sem o conteúdo. */
export type AttachmentMeta = Pick<typeof attachment.$inferSelect, keyof typeof META>;

/** Imagens e anexos das páginas (ADR 0033). Quem chama já conferiu o acesso à página. */
@Injectable()
export class AttachmentsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async create(input: {
    /** Só no import, que escreve os links antes de guardar os arquivos. */
    id?: string;
    workspaceId: string;
    pageId: string;
    userId: string;
    name: string;
    data: Buffer;
  }): Promise<AttachmentInfo> {
    const type = imageType(input.data);
    const row = {
      id: input.id ?? randomUUID(),
      workspaceId: input.workspaceId,
      pageId: input.pageId,
      name: fileName(input.name),
      type: type ?? 'application/octet-stream',
      size: input.data.length,
      blobSha: blobSha(input.data),
      data: input.data,
      createdBy: input.userId,
    };
    await this.db.insert(attachment).values(row);
    return { id: row.id, name: row.name, size: row.size, image: type !== null };
  }

  async find(id: string): Promise<AttachmentMeta | null> {
    const [row] = await this.db.select(META).from(attachment).where(eq(attachment.id, id)).limit(1);
    return row ?? null;
  }

  /** Os que existem neste workspace, por id. */
  async list(workspaceId: string, ids: string[]): Promise<Map<string, AttachmentMeta>> {
    if (!ids.length) return new Map();
    const rows = await this.db
      .select(META)
      .from(attachment)
      .where(and(eq(attachment.workspaceId, workspaceId), inArray(attachment.id, ids)));
    return new Map(rows.map((row) => [row.id, row]));
  }

  async read(id: string): Promise<Buffer | null> {
    const [row] = await this.db
      .select({ data: attachment.data })
      .from(attachment)
      .where(eq(attachment.id, id))
      .limit(1);
    return row ? Buffer.from(row.data) : null;
  }
}

/** Nome sem caminho nem caracteres que quebram cabeçalho ou sistema de arquivos. */
function fileName(value: string): string {
  const base = value.split(/[\\/]/).pop() ?? '';
  const clean = base
    .replace(/[\p{Cc}<>:"|?*]/gu, '')
    .replace(/^\.+/, '')
    .trim();
  if (clean.length <= ATTACHMENT_NAME_MAX) return clean || 'arquivo';
  const extension = /\.[\w]{1,10}$/.exec(clean)?.[0] ?? '';
  return clean.slice(0, ATTACHMENT_NAME_MAX - extension.length) + extension;
}
