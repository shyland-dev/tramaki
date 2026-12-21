import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
} from '@angular/core';
import { IconComponent, SnackbarService, TooltipDirective } from '@shyland-dev/ui';
import type { UpdateInfo } from '@tramaki/shared';
import { BrandingService } from '../brand/branding';
import { BUILD_INFO } from '../build-info';
import { I18n } from '../i18n/i18n';

/** localStorage: release nova já avisada (o aviso aparece uma vez por versão). */
export const NOTIFIED_RELEASE_KEY = 'tramaki.update.notified';

/**
 * Rodapé do app (issue #112): versão e build do web, para saber o que está rodando, e o aviso de
 * release nova do Tramaki publicada no repositório (para quem cuida do self-host atualizar).
 */
@Component({
  selector: 'app-footer',
  imports: [IconComponent, TooltipDirective],
  template: `
    <!-- div: o <footer> já é o do shell; dois marcos iguais confundem o leitor de tela. -->
    <div class="footer shy-small">
      <!-- Com marca própria, o crédito fica; o link do código cumpre a AGPL (ADR 0044). -->
      <span [shyTooltip]="details()">
        <!-- Sem marca, texto: o rodapé fica por cima do fim da página e um link ali disputaria o toque. -->
        @if (branding.current().name) {
          {{ i18n.t().footer.madeWith }}
          <a class="source" [href]="source" target="_blank" rel="noopener">Tramaki {{ version }}</a>
        } @else {
          <span>Tramaki {{ version }}</span>
        }
        · build <code>{{ commit }}</code>
      </span>
      @if (update(); as release) {
        <a class="update" [href]="release.url" target="_blank" rel="noopener">
          <shy-icon name="arrow-up-circle" />
          {{ i18n.t().footer.newVersion(release.version) }}
        </a>
      }
    </div>
  `,
  styleUrl: './app-footer.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppFooter {
  private readonly snackbar = inject(SnackbarService);
  protected readonly i18n = inject(I18n);

  protected readonly branding = inject(BrandingService);
  protected readonly version = BUILD_INFO.version;
  /** Código desta versão; sem release (dev), o repositório. */
  protected readonly source = /^\d/.test(BUILD_INFO.version)
    ? `https://github.com/shyland-dev/tramaki/tree/v${BUILD_INFO.version}`
    : 'https://github.com/shyland-dev/tramaki';
  protected readonly commit = BUILD_INFO.commit.slice(0, 7);
  protected readonly info = signal<UpdateInfo | null>(null);
  protected readonly update = computed(() => this.info()?.latest ?? null);
  protected readonly details = computed(() => {
    const server = this.info()?.current;
    const web = `Web ${BUILD_INFO.version} (${BUILD_INFO.commit})`;
    return server && server !== BUILD_INFO.version
      ? `${web} · ${this.i18n.t().footer.server(server)}`
      : web;
  });

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    void this.load();
    afterNextRender(() => this.publishHeight());
  }

  /**
   * Altura real do rodapé fixo em --tramaki-footer-height, para o que gruda acima dele: com o aviso de
   * versão nova num celular estreito ele quebra em duas linhas (#361), e com o teclado aberto some. Vai
   * como fração da tela; até medir, vale a estimativa de uma linha do styles.css.
   */
  private publishHeight(): void {
    const footer = this.host.closest('footer');
    if (!footer || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const measure = () => {
      const ratio = Math.ceil(footer.getBoundingClientRect().height) / window.innerHeight;
      root.style.setProperty(
        '--tramaki-footer-height',
        `calc(var(--shy-dynamic-height) * ${ratio.toFixed(5)})`,
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(footer, { box: 'border-box' });
    window.addEventListener('resize', measure);
    this.destroyRef.onDestroy(() => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      root.style.removeProperty('--tramaki-footer-height');
    });
  }

  private async load(): Promise<void> {
    try {
      const response = await fetch('/api/updates');
      if (!response.ok) return;
      const info = (await response.json()) as UpdateInfo;
      this.info.set(info);
      if (info.latest) await this.notify(info.latest);
    } catch {
      // Sem rede: o rodapé fica só com a versão do web.
    }
  }

  private async notify(release: NonNullable<UpdateInfo['latest']>): Promise<void> {
    if (localStorage.getItem(NOTIFIED_RELEASE_KEY) === release.version) return;
    localStorage.setItem(NOTIFIED_RELEASE_KEY, release.version);
    const t = this.i18n.t().footer;
    const ref = this.snackbar.show(t.released(release.version), {
      id: 'tramaki-release',
      action: { label: t.seeWhatsNew },
      duration: 10000,
    });
    if ((await ref.closed) === 'action') window.open(release.url, '_blank', 'noopener');
  }
}
