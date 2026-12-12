import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AlertComponent, ButtonComponent, CardComponent, SkeletonComponent } from '@shyland-dev/ui';
import { isRole, ROLE_LABELS } from '@tramaki/shared';
import { AuthService } from '../auth/auth.service';
import { type InvitationDetail, WorkspaceService } from './workspace.service';

// /invite/:id: quem foi convidado aceita ou recusa (precisa estar logado com o email do convite).
@Component({
  selector: 'app-invite',
  imports: [RouterLink, AlertComponent, ButtonComponent, CardComponent, SkeletonComponent],
  template: `
    <section class="shy-container page">
      <shy-card [elevation]="2">
        <h1 slot="header" class="shy-h4">Convite</h1>
        @if (error(); as message) {
          <shy-alert intent="warning">{{ message }}</shy-alert>
          <p><a shyButton variant="link" routerLink="/">Ir para o início</a></p>
        } @else if (invitation(); as inv) {
          <p>
            Você foi convidado para o workspace <strong>{{ inv.organizationName }}</strong> como
            <strong>{{ roleLabel(inv.role) }}</strong>.
          </p>
          <p class="muted shy-small">
            Convite para {{ inv.email }}, enviado por {{ inv.inviterEmail }}.
          </p>
          <div class="shy-cluster actions">
            <button
              shyButton
              type="button"
              variant="ghost"
              intent="neutral"
              [disabled]="busy()"
              (click)="reject()"
            >
              Recusar
            </button>
            <button shyButton type="button" [loading]="busy()" (click)="accept(inv)">
              Aceitar
            </button>
          </div>
        } @else {
          <shy-skeleton variant="text" />
        }
      </shy-card>
    </section>
  `,
  styles: `
    .page {
      max-inline-size: calc(var(--shy-responsive-unit) * 260);
      padding-block-start: var(--shy-space-10);
      padding-block-end: var(--shy-space-10);
    }
    h1 {
      margin-block-start: 0;
      margin-block-end: 0;
    }
    .muted {
      color: var(--shy-color-text-muted);
    }
    .actions {
      --shy-cluster-justify: flex-end;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Invite {
  private readonly service = inject(WorkspaceService);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);

  readonly id = input.required<string>();
  protected readonly invitation = signal<InvitationDetail | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  constructor() {
    effect(() => void this.load(this.id()));
  }

  private async load(id: string): Promise<void> {
    const result = await this.service.invitation(id);
    if (result.error !== undefined) {
      const email = this.auth.user()?.email;
      this.error.set(email ? `${result.error} Você está logado como ${email}.` : result.error);
    } else this.invitation.set(result.data);
  }

  protected roleLabel(role: string | null): string {
    return isRole(role) ? ROLE_LABELS[role] : (role ?? '');
  }

  protected async accept(invitation: InvitationDetail): Promise<void> {
    this.busy.set(true);
    const result = await this.service.accept(invitation.id);
    this.busy.set(false);
    if (result.error !== undefined) this.error.set(result.error);
    else await this.router.navigate(['/w', invitation.organizationSlug]);
  }

  protected async reject(): Promise<void> {
    this.busy.set(true);
    await this.service.reject(this.id());
    await this.router.navigateByUrl('/');
  }
}
