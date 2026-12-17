import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, eq, schema, type Db } from '@tramaki/db';
import {
  builtinTemplateMarkdown,
  can,
  MAX_TEMPLATES,
  type PageTemplate,
  type Role,
  type TemplateCreate,
} from '@tramaki/shared';
import { withoutAttachments } from '@tramaki/shared/editor';
import { fromMarkdown } from '@tramaki/shared/editor/from-markdown';
import { recordAudit, userActor } from '../audit/audit.js';
import { rethrowUniqueViolation } from '../common/validation.js';
import { DB } from '../db/db.token.js';
import { RevisionsService } from '../revisions/revisions.service.js';
import { SessionsService } from '../sessions/sessions.service.js';

const { pageTemplate, user } = schema;

/** Modelos de página (ADR 0038). A rota já conferiu que a pessoa escreve no Staging do workspace. */
@Injectable()
export class TemplatesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly sessions: SessionsService,
    private readonly revisions: RevisionsService,
  ) {}

  async list(workspaceId: string, userId: string, role: Role): Promise<PageTemplate[]> {
    const rows = await this.db
      .select({
        id: pageTemplate.id,
        name: pageTemplate.name,
        authorId: pageTemplate.createdBy,
        createdBy: user.name,
      })
      .from(pageTemplate)
      .leftJoin(user, eq(user.id, pageTemplate.createdBy))
      .where(eq(pageTemplate.workspaceId, workspaceId))
      .orderBy(asc(pageTemplate.name));
    return rows.map(({ authorId, ...row }) => ({
      ...row,
      canDelete: authorId === userId || can(role, 'workspace:manage'),
    }));
  }

  /** Copia o rascunho atual da página. Imagens e anexos ficam de fora: são da página de origem. */
  async create(
    workspaceId: string,
    { name, pageId }: TemplateCreate,
    author: Parameters<typeof userActor>[0],
  ): Promise<PageTemplate> {
    const [head, draft] = await Promise.all([
      this.revisions.get(workspaceId, pageId, null),
      this.sessions.draft(workspaceId, pageId),
    ]);
    const draftIsNewer =
      draft && (!head || Date.parse(draft.updatedAt) >= Date.parse(head.createdAt));
    const source = draftIsNewer ? draft : head;
    if (!source?.contentMd.trim())
      throw new BadRequestException('A página ainda não tem conteúdo para virar modelo.');
    const content = withoutAttachments(source.content as Parameters<typeof withoutAttachments>[0]);
    const id = randomUUID();
    try {
      await this.db.transaction(async (tx) => {
        const count = await tx.$count(pageTemplate, eq(pageTemplate.workspaceId, workspaceId));
        if (count >= MAX_TEMPLATES)
          throw new BadRequestException(`O workspace já tem ${MAX_TEMPLATES} modelos.`);
        await tx
          .insert(pageTemplate)
          .values({ id, workspaceId, name, content, createdBy: author.id });
        await recordAudit(tx, {
          workspaceId,
          actor: userActor(author),
          action: 'template.created',
          target: { type: 'template', id, label: name },
        });
      });
    } catch (error) {
      rethrowUniqueViolation(error, 'Já existe um modelo com esse nome.');
    }
    return { id, name, createdBy: author.name, canDelete: true };
  }

  async remove(
    workspaceId: string,
    id: string,
    person: Parameters<typeof userActor>[0],
    role: Role,
  ): Promise<void> {
    const where = and(eq(pageTemplate.workspaceId, workspaceId), eq(pageTemplate.id, id));
    await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ name: pageTemplate.name, createdBy: pageTemplate.createdBy })
        .from(pageTemplate)
        .where(where)
        .for('update');
      if (!row) throw new NotFoundException('Modelo não encontrado');
      if (row.createdBy !== person.id && !can(role, 'workspace:manage'))
        throw new ForbiddenException('Só quem criou ou um admin pode excluir o modelo');
      await tx.delete(pageTemplate).where(where);
      await recordAudit(tx, {
        workspaceId,
        actor: userActor(person),
        action: 'template.deleted',
        target: { type: 'template', id, label: row.name },
      });
    });
  }

  /** Documento de um modelo do app ou do workspace. */
  async content(workspaceId: string, id: string): Promise<object> {
    const markdown = builtinTemplateMarkdown(id);
    if (markdown !== null) return fromMarkdown(markdown);
    const [row] = await this.db
      .select({ content: pageTemplate.content })
      .from(pageTemplate)
      .where(and(eq(pageTemplate.workspaceId, workspaceId), eq(pageTemplate.id, id)));
    if (!row) throw new NotFoundException('Modelo não encontrado');
    return row.content;
  }
}
