import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { Meta } from '@angular/platform-browser';
import { AlertComponent, SkeletonComponent } from '@shyland-dev/ui';
import type { DocumentJson, SharedPage } from '@tramaki/shared';
import { Logo } from '../brand/logo';
import { ThemeSwitch } from '../brand/theme-switch';
import { I18n } from '../i18n/i18n';
import { usePageTitle } from '../page-title';
import { DocumentView } from '../production/document-view';
import { WikiService } from '../workspaces/wiki.service';

// /s/:token (ADR 0041): uma página publicada, para quem tem o link e não tem conta. Só o texto oficial,
// sem nada que leve para dentro do workspace.
@Component({
  selector: 'app-shared-page',
  imports: [AlertComponent, SkeletonComponent, DocumentView, Logo, ThemeSwitch],
  template: `
    @let t = i18n.t().publicLinks;
    <header class="bar">
      <app-logo />
      <app-theme-switch />
    </header>
    <main>
      @if (page(); as item) {
        <h1 class="shy-h2">{{ item.title }}</h1>
        <p class="muted shy-small">{{ t.published(i18n.date(item.publishedAt)) }}</p>
        <app-document-view
          [content]="content()!"
          workspaceSlug=""
          [label]="item.title"
          [official]="true"
          [titleLinks]="false"
          [attachmentUrl]="attachmentUrl()"
        />
      } @else if (missing()) {
        <h1 class="shy-h3">{{ t.section }}</h1>
        <shy-alert intent="warning">{{ t.missing }} {{ t.missingHint }}</shy-alert>
      } @else if (error(); as message) {
        <h1 class="shy-h3">{{ t.section }}</h1>
        <shy-alert intent="danger" [urgent]="true">{{ message }}</shy-alert>
      } @else {
        <shy-skeleton variant="text" />
        <shy-skeleton variant="text" />
      }
    </main>
  `,
  styles: `
    :host {
      display: block;
      min-block-size: var(--shy-dynamic-height);
      background-color: var(--shy-color-bg);
    }

    .bar,
    main {
      max-inline-size: calc(var(--shy-responsive-unit) * 400);
      margin-inline-start: auto;
      margin-inline-end: auto;
      padding-inline-start: var(--shy-space-4);
      padding-inline-end: var(--shy-space-4);
    }

    .bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-block-start: var(--shy-space-3);
      padding-block-end: var(--shy-space-3);
    }

    main {
      padding-block-start: var(--shy-space-4);
      padding-block-end: var(--shy-space-10);
    }

    h1 {
      margin-block-start: 0;
      margin-block-end: var(--shy-space-2);
      overflow-wrap: anywhere;
    }

    .muted {
      margin-block-start: 0;
      margin-block-end: var(--shy-space-4);
      color: var(--shy-color-text-muted);
    }

    @media print {
      .bar {
        display: none;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SharedPageView {
  protected readonly i18n = inject(I18n);
  private readonly wiki = inject(WikiService);

  /** Vem da rota (`withComponentInputBinding`). */
  readonly token = input.required<string>();

  protected readonly page = signal<SharedPage | null>(null);
  protected readonly missing = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly content = computed(() => this.page()?.content as DocumentJson | undefined);
  protected readonly attachmentUrl = computed(() => {
    const base = `/api/public/${encodeURIComponent(this.token())}/attachments/`;
    return (id: string) => base + encodeURIComponent(id);
  });

  constructor() {
    usePageTitle(
      () => this.page()?.title,
      () => this.i18n.t().publicLinks.section,
    );
    // Fora dos buscadores, e o endereço (que é a chave) não vai para os sites que a página cita.
    const meta = inject(Meta);
    const tags = [
      { name: 'robots', content: 'noindex' },
      { name: 'referrer', content: 'no-referrer' },
    ].map((tag) => meta.addTag(tag));
    inject(DestroyRef).onDestroy(() => tags.forEach((tag) => tag && meta.removeTagElement(tag)));
    effect(() => {
      const token = this.token();
      untracked(() => void this.load(token));
    });
  }

  private async load(token: string): Promise<void> {
    const result = await this.wiki.sharedPage(token);
    if (this.token() !== token) return;
    this.page.set(result.data ?? null);
    this.missing.set(result.error !== undefined && result.status === 404);
    this.error.set(result.error ?? null);
  }
}
