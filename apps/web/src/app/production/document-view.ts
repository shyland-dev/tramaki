import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import { Editor, type AnyExtension, type JSONContent } from '@tiptap/core';
import type { DocumentJson, PageNode } from '@tramaki/shared';
import { createEditorExtensions, pageTitleResolver, withTitleLinks } from '@tramaki/shared/editor';
import { attachmentNode } from '../workspaces/attachments';
import { highlightedCodeBlock } from '../workspaces/code-highlight';
import { drawDiagram } from '../workspaces/mermaid';
import { TiptapEditorDirective } from 'ngx-tiptap';
import { pageLinkExtension } from '../workspaces/page-links';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { integrationLinkExtension, integrationPreviewHooks } from '../workspaces/integration-links';
import { WikiService } from '../workspaces/wiki.service';
import { I18n } from '../i18n/i18n';

// Documento só para leitura (Produção e versões antigas): o mesmo schema e a mesma tipografia do
// editor, sem toolbar e sem edição. Links entre páginas abrem a página no clique.
@Component({
  selector: 'app-document-view',
  imports: [TiptapEditorDirective],
  template: `
    @if (editor(); as instance) {
      <tiptap-editor [editor]="instance" />
    }
  `,
  styles: `
    :host {
      display: block;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DocumentView {
  protected readonly i18n = inject(I18n);
  private readonly router = inject(Router);
  private readonly wiki = inject(WikiService);
  // Opcional: fora do layout do workspace, os cartões de integração ficam só com o link.
  private readonly current = inject(CurrentWorkspace, { optional: true });

  readonly content = input.required<DocumentJson>();
  /** Páginas do workspace: título atual dos links (e links quebrados). */
  readonly pages = input<PageNode[]>([]);
  /** Space da página: desempata um `[[Título]]` repetido. */
  readonly spaceId = input<string>();
  readonly workspaceSlug = input.required<string>();
  /** Vazio: "Conteúdo da página" no idioma atual. */
  readonly label = input('');
  /** Versão oficial (Produção): folha com o fio da marca no topo. */
  readonly official = input(false);
  /** Extensões só de exibição, além do schema (ex.: as marcas da autoria). */
  readonly extensions = input<AnyExtension[]>([]);
  /** Mostra `[[Título]]` escrito como texto já como link. Troca nós: a autoria precisa do texto original. */
  readonly titleLinks = input(true);
  /** Bloco `mermaid` vira diagrama (ADR 0043). A autoria precisa do código, onde ficam as marcas. */
  readonly diagrams = input(true);
  /** Links abrem o rascunho da página, em vez da versão publicada. */
  readonly draftLinks = input(false);
  /** De onde vêm imagens e anexos (link público, ADR 0041). Lido só ao montar o editor. */
  readonly attachmentUrl = input<(id: string) => string>();

  readonly editor = signal<Editor | null>(null);
  /** Conteúdo que está no editor agora. */
  private shown: DocumentJson | null = null;

  constructor() {
    effect(() => {
      const pages = this.pages();
      const slug = this.workspaceSlug();
      const official = this.official();
      const label = this.label() || this.i18n.t().production.documentLabel;
      const extensions = this.extensions();
      const draft = this.draftLinks();
      // untracked: montar o editor lê outros signals (o próprio editor, as marcas da autoria), e cada
      // mudança neles recriaria o editor, em loop.
      untracked(() => this.mount({ pages, slug, official, label, extensions, draft }));
    });
    // Só o texto mudou (nova versão, rascunho ao vivo): atualiza no lugar, sem perder a rolagem.
    effect(() => {
      const content = this.content();
      const editor = this.editor();
      if (!editor || content === this.shown) return;
      this.shown = content;
      untracked(() => editor.commands.setContent(this.linked(content), { emitUpdate: false }));
    });
    inject(DestroyRef).onDestroy(() => this.editor()?.destroy());
  }

  private mount(view: {
    pages: PageNode[];
    slug: string;
    official: boolean;
    label: string;
    extensions: AnyExtension[];
    draft: boolean;
  }): void {
    const byId = new Map(view.pages.map((page) => [page.id, page]));
    const link = (id: string) => ['/w', view.slug, 'p', id, ...(view.draft ? [] : ['prod'])];
    this.editor()?.destroy();
    this.shown = this.content();
    this.editor.set(
      new Editor({
        extensions: [
          ...createEditorExtensions({
            codeBlock: highlightedCodeBlock.configure({
              drawDiagram: this.diagrams() ? drawDiagram : null,
            }),
          }).map((extension) =>
            extension.name === 'pageLink'
              ? pageLinkExtension({
                  page: (id) => byId.get(id),
                  href: (id) => this.router.serializeUrl(this.router.createUrlTree(link(id))),
                  open: (id) => void this.router.navigate(link(id)),
                })
              : extension.name === 'integrationLink'
                ? integrationLinkExtension(
                    integrationPreviewHooks(this.wiki, () => this.current?.detail()?.id),
                  )
                : attachmentNode(extension, this.attachmentUrl()),
          ),
          ...view.extensions,
        ],
        content: this.linked(this.shown),
        editable: false,
        editorProps: {
          attributes: {
            class: `tramaki-document tramaki-sheet${view.official ? ' tramaki-sheet--official' : ''}`,
            'aria-label': view.label,
          },
        },
      }),
    );
  }

  /** `[[Título]]` de página criada depois de salvar já aparece como link. */
  private linked(content: DocumentJson): JSONContent {
    if (!this.titleLinks()) return content as JSONContent;
    const byTitle = pageTitleResolver(this.pages());
    const spaceId = this.spaceId();
    return withTitleLinks(content as JSONContent, (title) => byTitle(title, spaceId));
  }
}
