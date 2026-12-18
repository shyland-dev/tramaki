import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  OnDestroy,
  signal,
} from '@angular/core';
import {
  AlertComponent,
  ButtonComponent,
  CardComponent,
  FormFieldComponent,
  IconComponent,
  InputComponent,
  SnackbarService,
} from '@shyland-dev/ui';
import {
  BRAND_ICON_TYPES,
  BRAND_IMAGE_MAX_BYTES,
  BRAND_IMAGES,
  BRAND_LOGO_TYPES,
  BRAND_NAME_MAX,
  DEFAULT_BRAND_NAME,
  paletteCss,
  type Palette,
  type BrandImage,
  type BrandingUpdate,
} from '@tramaki/shared';
import { BrandingService } from '../brand/branding';
import { I18n } from '../i18n/i18n';
import { AdminPalette } from './admin-palette';
import { AdminService } from './admin.service';

/** Mesma paleta, em qualquer ordem de chaves. */
function samePalette(a: Palette, b: Palette): boolean {
  const key = (palette: Palette) =>
    JSON.stringify(
      (['scales', 'dark', 'light'] as const).map((part) => Object.entries(palette[part]).sort()),
    );
  return key(a) === key(b);
}

/** Imagem escolhida e ainda não salva: `data:` URL, ou null para tirar a atual. */
type Pending = Partial<Record<BrandImage, string | null>>;

/** /admin/appearance: marca da instalação (white-label, ADR 0044). */
@Component({
  selector: 'app-admin-branding',
  imports: [
    AdminPalette,
    AlertComponent,
    ButtonComponent,
    CardComponent,
    FormFieldComponent,
    IconComponent,
    InputComponent,
  ],
  template: `
    @let t = i18n.t().admin.branding;
    <form class="form" (submit)="$event.preventDefault(); save()" novalidate>
      <section class="block" aria-labelledby="branding-brand">
        <h2 id="branding-brand" class="shy-h4">{{ t.brand }}</h2>
        <p class="muted">{{ t.intro }}</p>
        @if (error(); as message) {
          <shy-alert intent="danger" [urgent]="true">{{ message }}</shy-alert>
        }
        <shy-form-field [label]="t.name" [hint]="t.nameHint(defaultName)">
          <input
            shyInput
            autocomplete="off"
            [attr.maxlength]="nameMax"
            [placeholder]="defaultName"
            [value]="name()"
            (input)="name.set($any($event.target).value)"
          />
        </shy-form-field>

        <div class="images">
          @for (image of images; track image) {
            <shy-card [elevation]="1" class="image">
              <h3 slot="header" class="shy-h6">{{ t.images[image].title }}</h3>
              <div class="body">
                <div
                  class="preview"
                  [class.preview--light]="image === 'logoLight'"
                  [class.preview--icon]="image === 'icon'"
                >
                  @if (preview(image); as src) {
                    <img [src]="src" [alt]="t.images[image].title" />
                  } @else {
                    <span class="muted shy-small">{{ t.none }}</span>
                  }
                </div>
                <p class="muted shy-small">{{ t.images[image].hint }}</p>
                <input
                  #file
                  class="shy-sr-only"
                  type="file"
                  tabindex="-1"
                  aria-hidden="true"
                  [accept]="accept(image)"
                  (change)="pick(image, file)"
                />
                <div class="actions">
                  <button
                    shyButton
                    type="button"
                    size="sm"
                    variant="outline"
                    intent="neutral"
                    [attr.aria-label]="t.chooseOf(t.images[image].title)"
                    (click)="file.click()"
                  >
                    <shy-icon slot="start" name="upload" />
                    {{ t.choose }}
                  </button>
                  @if (preview(image)) {
                    <button
                      shyButton
                      type="button"
                      size="sm"
                      variant="ghost"
                      intent="danger"
                      [attr.aria-label]="t.removeOf(t.images[image].title)"
                      (click)="remove(image)"
                    >
                      <shy-icon slot="start" name="trash" />
                      {{ t.remove }}
                    </button>
                  }
                </div>
              </div>
            </shy-card>
          }
        </div>
      </section>

      <app-admin-palette [(palette)]="palette" />

      <div class="actions sticky">
        <button shyButton type="submit" [loading]="saving()" [disabled]="!changed()">
          <shy-icon slot="start" name="check-lg" />
          {{ t.save }}
        </button>
        @if (changed()) {
          <button shyButton type="button" variant="ghost" intent="neutral" (click)="reset()">
            {{ t.discard }}
          </button>
        }
      </div>
    </form>
  `,
  styleUrl: './admin-branding.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminBranding implements OnDestroy {
  protected readonly i18n = inject(I18n);
  private readonly admin = inject(AdminService);
  private readonly branding = inject(BrandingService);
  private readonly snackbar = inject(SnackbarService);

  protected readonly images = BRAND_IMAGES;
  protected readonly defaultName = DEFAULT_BRAND_NAME;
  protected readonly nameMax = BRAND_NAME_MAX;
  protected readonly name = signal(this.branding.current().name);
  protected readonly pending = signal<Pending>({});
  protected readonly palette = signal<Palette>(this.branding.current().palette);
  private readonly paletteChanged = computed(
    () => !samePalette(this.palette(), this.branding.current().palette),
  );
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly changed = computed(
    () =>
      this.name().trim() !== this.branding.current().name ||
      Object.keys(this.pending()).length > 0 ||
      this.paletteChanged(),
  );

  constructor() {
    // Prévia ao vivo: o app todo com a paleta em edição, até salvar, descartar ou sair.
    effect(() => this.branding.preview(this.paletteChanged() ? paletteCss(this.palette()) : null));
  }

  ngOnDestroy(): void {
    this.branding.preview(null);
  }

  protected preview(image: BrandImage): string | null {
    const pending = this.pending();
    return image in pending ? pending[image]! : this.branding.image(image);
  }

  protected accept(image: BrandImage): string {
    return (image === 'icon' ? BRAND_ICON_TYPES : BRAND_LOGO_TYPES).join(',');
  }

  protected async pick(image: BrandImage, input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const t = this.i18n.t().admin.branding;
    // O server confere o conteúdo; aqui só evita mandar o que com certeza volta.
    if (file.size > BRAND_IMAGE_MAX_BYTES) {
      this.error.set(t.tooLarge(t.images[image].title));
      return;
    }
    this.error.set(null);
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    this.pending.update((current) => ({ ...current, [image]: url }));
  }

  protected remove(image: BrandImage): void {
    this.pending.update((current) => {
      const next = { ...current };
      // Ainda não salva: desfaz a escolha. Já salva: marca para tirar.
      if (next[image] && this.branding.image(image) === null) delete next[image];
      else next[image] = null;
      return next;
    });
  }

  protected reset(): void {
    this.name.set(this.branding.current().name);
    this.pending.set({});
    this.palette.set(this.branding.current().palette);
    this.error.set(null);
  }

  protected async save(): Promise<void> {
    if (!this.changed() || this.saving()) return;
    this.saving.set(true);
    this.error.set(null);
    const input: BrandingUpdate = {
      name: this.name().trim(),
      images: this.pending(),
      ...(this.paletteChanged() ? { palette: this.palette() } : {}),
    };
    const result = await this.admin.updateBranding(input);
    this.saving.set(false);
    if (result.error !== undefined || !result.data) {
      this.error.set(result.error ?? this.i18n.t().admin.branding.failed);
      return;
    }
    this.branding.apply(result.data);
    this.pending.set({});
    this.name.set(result.data.name);
    this.palette.set(result.data.palette);
    this.snackbar.show(this.i18n.t().admin.branding.saved, { intent: 'success' });
  }
}
