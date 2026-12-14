import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AlertComponent, ButtonComponent, SkeletonComponent } from '@shyland-dev/ui';
import { type InvitationPreview, isRole, ROLE_LABELS_BY_LOCALE } from '@tramaki/shared';
import { AuthFrame } from '../auth/auth-frame';
import { AuthService } from '../auth/auth.service';
import { WorkspaceService } from './workspace.service';
import { I18n } from '../i18n/i18n';

/** O que a tela mostra, conforme o convite e a sessão. */
export type InviteView =
  'loading' | 'missing' | 'expired' | 'closed' | 'guest' | 'other-account' | 'ready';

export function inviteView(
  preview: InvitationPreview | null | undefined,
  userEmail: string | null | undefined,
): InviteView {
  if (preview === undefined) return 'loading';
  if (preview === null) return 'missing';
  if (preview.state !== 'pending') return preview.state;
  if (!userEmail) return 'guest';
  return userEmail.toLowerCase() === preview.email.toLowerCase() ? 'ready' : 'other-account';
}

// /invite/:id é pública: quem não tem conta é levado a criar uma e volta aqui já aceitando
// (`?accept=1`). Aceitar continua exigindo sessão com o email do convite.
@Component({
  selector: 'app-invite',
  imports: [RouterLink, AlertComponent, ButtonComponent, SkeletonComponent, AuthFrame],
  template: `
    @let t = i18n.t().invite;
    @let c = i18n.t().common;
    <app-auth-frame>
      <h1 class="shy-h2">{{ t.title }}</h1>
      <span class="tramaki-thread thread" aria-hidden="true"></span>

      @if (preview(); as inv) {
        <p class="lead">
          <strong>{{ inv.inviterName }}</strong> {{ t.invitedBy }}
          <strong>{{ inv.workspaceName }}</strong> {{ t.as }}
          <strong>{{ roleLabel(inv.role) }}</strong>.
        </p>
      }

      @if (error(); as message) {
        <shy-alert intent="danger" [urgent]="true">{{ message }}</shy-alert>
      }

      @switch (view()) {
        @case ('loading') {
          <shy-skeleton variant="text" />
        }
        @case ('missing') {
          <shy-alert intent="warning">{{ t.missing }}</shy-alert>
          <p>
            <a shyButton variant="link" routerLink="/">{{ c.goHome }}</a>
          </p>
        }
        @case ('expired') {
          <shy-alert intent="warning">{{ t.expired }}</shy-alert>
          <p>
            <a shyButton variant="link" routerLink="/">{{ c.goHome }}</a>
          </p>
        }
        @case ('closed') {
          <shy-alert intent="info">{{ t.closed }}</shy-alert>
          <p>
            <a shyButton variant="link" routerLink="/">{{ c.goHome }}</a>
          </p>
        }
        @case ('guest') {
          @if (preview(); as inv) {
            <p class="muted shy-small">{{ t.inviteFor(inv.email) }}</p>
            <div class="shy-stack actions">
              @if (inv.accountExists) {
                <a shyButton [block]="true" routerLink="/login" [queryParams]="authParams(inv)">
                  {{ t.signInToAccept }}
                </a>
              } @else {
                <a shyButton [block]="true" routerLink="/signup" [queryParams]="authParams(inv)">
                  {{ t.signUpToAccept }}
                </a>
              }
            </div>
            <p class="switch shy-small">
              @if (inv.accountExists) {
                {{ i18n.t().login.noAccount }}
                <a shyButton variant="link" routerLink="/signup" [queryParams]="authParams(inv)">
                  {{ c.signUp }}
                </a>
              } @else {
                {{ i18n.t().signup.hasAccount }}
                <a shyButton variant="link" routerLink="/login" [queryParams]="authParams(inv)">
                  {{ c.signIn }}
                </a>
              }
            </p>
          }
        }
        @case ('other-account') {
          @if (preview(); as inv) {
            <shy-alert intent="warning">{{
              t.otherAccount(inv.email, userEmail() ?? '')
            }}</shy-alert>
            <div class="shy-stack actions">
              <button shyButton type="button" [block]="true" (click)="switchAccount()">
                {{ t.switchAccount(inv.email) }}
              </button>
              <a shyButton variant="ghost" intent="neutral" [block]="true" routerLink="/">
                {{ c.backHome }}
              </a>
            </div>
          }
        }
        @case ('ready') {
          @if (preview(); as inv) {
            <div class="shy-stack actions">
              <button
                shyButton
                type="button"
                [block]="true"
                [loading]="busy()"
                (click)="acceptInvitation(inv)"
              >
                {{ t.accept }}
              </button>
              <button
                shyButton
                type="button"
                variant="ghost"
                intent="neutral"
                [block]="true"
                [disabled]="busy()"
                (click)="reject()"
              >
                {{ c.decline }}
              </button>
            </div>
          }
        }
      }
    </app-auth-frame>
  `,
  styleUrl: '../auth/auth-page.css',
  styles: `
    .muted {
      color: var(--shy-color-text-muted);
    }
    .actions {
      --shy-stack-gap: var(--shy-space-3);
      margin-block-start: var(--shy-space-6);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Invite {
  private readonly service = inject(WorkspaceService);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18n);

  readonly id = input.required<string>();
  /** Query param `?accept=1`: volta do cadastro/login e aceita sozinho. */
  readonly accept = input<string>();

  /** undefined = carregando; null = não encontrado. */
  protected readonly preview = signal<InvitationPreview | null | undefined>(undefined);
  protected readonly sessionChecked = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly userEmail = computed(() => this.auth.user()?.email ?? null);
  protected readonly view = computed<InviteView>(() =>
    this.sessionChecked() ? inviteView(this.preview(), this.userEmail()) : 'loading',
  );

  constructor() {
    effect(() => void this.load(this.id()));
  }

  private async load(id: string): Promise<void> {
    const [preview] = await Promise.all([this.service.preview(id), this.auth.ensureSession()]);
    this.preview.set(preview);
    this.sessionChecked.set(true);
    if (preview && this.accept() === '1' && this.view() === 'ready')
      await this.acceptInvitation(preview);
  }

  protected roleLabel(role: string): string {
    return isRole(role) ? ROLE_LABELS_BY_LOCALE[this.i18n.locale()][role] : role;
  }

  /** Cadastro/login pré-preenchem o email e voltam para cá aceitando. */
  protected authParams(inv: InvitationPreview): Record<string, string> {
    return { email: inv.email, redirect: `/invite/${inv.id}?accept=1` };
  }

  protected async acceptInvitation(inv: InvitationPreview): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    const result = await this.service.accept(inv.id);
    this.busy.set(false);
    if (result.error !== undefined) this.error.set(result.error);
    else await this.router.navigate(['/w', inv.workspaceSlug]);
  }

  protected async reject(): Promise<void> {
    this.busy.set(true);
    await this.service.reject(this.id());
    await this.router.navigateByUrl('/');
  }

  protected async switchAccount(): Promise<void> {
    await this.auth.signOut();
  }
}
