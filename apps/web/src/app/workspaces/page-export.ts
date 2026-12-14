import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import {
  ButtonComponent,
  IconComponent,
  MenuComponent,
  MenuDirective,
  MenuItemComponent,
  TooltipDirective,
} from '@shyland-dev/ui';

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
    <button
      shyButton
      type="button"
      variant="outline"
      intent="neutral"
      class="tramaki-compact"
      shyTooltip="Baixar em Markdown ou salvar como PDF"
      [shyMenu]="menu"
      shyMenuPlacement="bottom-end"
    >
      <shy-icon slot="start" name="download" />
      <span class="tramaki-wide-label">Exportar</span>
    </button>
    <ng-template #menu>
      <shy-menu label="Exportar a página">
        <button shyMenuItem (click)="downloadMarkdown()">
          <shy-icon slot="start" name="code-square" />
          Baixar .md
        </button>
        <button shyMenuItem (click)="print()">
          <shy-icon slot="start" name="file-earmark-text" />
          Salvar como PDF
        </button>
      </shy-menu>
    </ng-template>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageExport {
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
  const text = `# ${title}\n\n${markdown}`;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fileName}.md`;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * PDF pela impressão do navegador ("Salvar como PDF"). O CSS de impressão (styles.css) deixa só
 * o título e o conteúdo; durante a impressão o tema fica claro, para o PDF sair com fundo branco.
 */
export function printPage(title: string): void {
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
