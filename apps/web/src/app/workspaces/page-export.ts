import { ChangeDetectionStrategy, Component, input, inject } from '@angular/core';
import {
  ButtonComponent,
  IconComponent,
  MenuComponent,
  MenuDirective,
  MenuItemComponent,
  TooltipDirective,
} from '@shyland-dev/ui';
import { I18n } from '../i18n/i18n';

/**
 * Exportar a página (#128): baixar em Markdown ou salvar como PDF pela impressão do navegador.
 * `markdown` é chamado na hora do clique, para pegar o conteúdo atual do editor.
 */
@Component({
  selector: 'app-page-export',
  imports: [
    ButtonComponent,
    IconComponent,
    MenuComponent,
    MenuDirective,
    MenuItemComponent,
    TooltipDirective,
  ],
  template: `
    @let t = i18n.t().pageExtras;
    <button
      shyButton
      type="button"
      variant="outline"
      intent="neutral"
      class="tramaki-compact"
      [shyTooltip]="t.exportHint"
      [shyMenu]="menu"
      shyMenuPlacement="bottom-end"
    >
      <shy-icon slot="start" name="download" />
      <span class="tramaki-wide-label">{{ t.export }}</span>
    </button>
    <ng-template #menu>
      <shy-menu [label]="t.exportLabel">
        <button shyMenuItem (click)="downloadMarkdown()">
          <shy-icon slot="start" name="code-square" />
          {{ i18n.t().editor.downloadMd }}
        </button>
        <button shyMenuItem (click)="print()">
          <shy-icon slot="start" name="file-earmark-text" />
          {{ i18n.t().editor.savePdf }}
        </button>
      </shy-menu>
    </ng-template>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageExport {
  protected readonly i18n = inject(I18n);
  readonly title = input.required<string>();
  /** Nome do arquivo, sem extensão (o slug da página). */
  readonly fileName = input.required<string>();
  readonly markdown = input.required<() => string>();

  protected downloadMarkdown(): void {
    downloadPageMarkdown(this.title(), this.fileName(), this.markdown()());
  }

  protected print(): void {
    printPage(this.title());
  }
}

/** Baixa a página como `<fileName>.md`, com o título como `#`. Também usado no menu do editor. */
export function downloadPageMarkdown(title: string, fileName: string, markdown: string): void {
  // Imagens e anexos: o endereço completo funciona fora do Tramaki (para quem tem acesso).
  const body = markdown.replaceAll('](/api/attachments/', `](${location.origin}/api/attachments/`);
  const text = `# ${title}\n\n${body}`;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fileName}.md`;
  link.click();
  URL.revokeObjectURL(url);
}

/** Tempo máximo esperando as imagens antes de imprimir. */
const IMAGES_WAIT_MS = 10_000;

/**
 * PDF pela impressão do navegador ("Salvar como PDF"). O CSS de impressão (styles.css) deixa só
 * o título e o conteúdo; durante a impressão o tema fica claro, para o PDF sair com fundo branco.
 */
export function printPage(title: string): void {
  const pending = [...document.querySelectorAll<HTMLImageElement>('.tramaki-image img')].filter(
    (image) => !image.complete,
  );
  if (!pending.length) return print(title);
  // Imagem abaixo da tela ainda não carregou (`lazy`) e sairia em branco no PDF.
  const loaded = pending.map((image) => {
    image.loading = 'eager';
    return image.decode().catch(() => undefined);
  });
  const limit = new Promise((resolve) => setTimeout(resolve, IMAGES_WAIT_MS));
  void Promise.race([Promise.all(loaded), limit]).then(() => print(title));
}

function print(title: string): void {
  const root = document.documentElement;
  const theme = root.getAttribute('data-theme');
  const previousTitle = document.title;
  root.setAttribute('data-theme', 'light');
  // O título da aba vira o nome sugerido do arquivo PDF.
  document.title = title;
  window.addEventListener(
    'afterprint',
    () => {
      if (theme === null) root.removeAttribute('data-theme');
      else root.setAttribute('data-theme', theme);
      document.title = previousTitle;
    },
    { once: true },
  );
  window.print();
}
