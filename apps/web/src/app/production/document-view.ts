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
import { Editor, type JSONContent } from '@tiptap/core';
import type { DocumentJson, PageNode } from '@tramaki/shared';
import { createEditorExtensions, pageTitleResolver, withTitleLinks } from '@tramaki/shared/editor';
import { highlightedCodeBlock } from '../workspaces/code-highlight';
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

  protected readonly editor = signal<Editor | null>(null);

  constructor() {
    effect(() => {
      const byId = new Map(this.pages().map((page) => [page.id, page]));
      const byTitle = pageTitleResolver(this.pages());
      const spaceId = this.spaceId();
      const slug = this.workspaceSlug();
      const link = (id: string) => ['/w', slug, 'p', id, 'prod'];
      // untracked: ler o editor anterior aqui faria o effect rodar de novo a cada set (loop).
      untracked(() => this.editor())?.destroy();
      this.editor.set(
        new Editor({
          extensions: createEditorExtensions({ codeBlock: highlightedCodeBlock }).map(
            (extension) =>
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
                  : extension,
          ),
          // `[[Título]]` de página criada depois de salvar já aparece como link.
          content: withTitleLinks(this.content() as JSONContent, (title) =>
            byTitle(title, spaceId),
          ),
          editable: false,
          editorProps: {
            attributes: {
              class: `tramaki-document tramaki-sheet${this.official() ? ' tramaki-sheet--official' : ''}`,
              'aria-label': this.label() || this.i18n.t().production.documentLabel,
            },
          },
        }),
      );
    });
    inject(DestroyRef).onDestroy(() => this.editor()?.destroy());
  }
}
