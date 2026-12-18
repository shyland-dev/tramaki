import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  AlertComponent,
  BadgeComponent,
  ButtonComponent,
  DrawerComponent,
  EmptyStateComponent,
  IconButtonComponent,
  IconComponent,
  SegmentedComponent,
  SegmentedItemComponent,
  ShyOverlayRef,
  SkeletonComponent,
  SnackbarService,
  SwitchComponent,
  TooltipDirective,
} from '@shyland-dev/ui';
import { isInvitationNotification, type AppNotification } from '@tramaki/shared';
import { I18n } from '../i18n/i18n';
import {
  notificationIcon,
  notificationLink,
  notificationQuery,
  notificationText,
} from './notification-view';
import { NotificationsService } from './notifications.service';
import { PushService } from './push.service';

// Painel lateral das notificações (ADR 0028), aberto pelo sininho do header.
@Component({
  selector: 'app-notifications-panel',
  imports: [
    RouterLink,
    AlertComponent,
    BadgeComponent,
    ButtonComponent,
    DrawerComponent,
    EmptyStateComponent,
    IconButtonComponent,
    IconComponent,
    SegmentedComponent,
    SegmentedItemComponent,
    SkeletonComponent,
    SwitchComponent,
    TooltipDirective,
  ],
  template: `
    @let t = i18n.t().notifications;
    <shy-drawer [heading]="t.title" [closeLabel]="t.close">
      <div class="toolbar">
        <shy-segmented
          size="sm"
          [label]="t.filter"
          [value]="notifications.onlyUnread() ? 'unread' : 'all'"
          (valueChange)="notifications.filter($event === 'unread')"
        >
          <shy-segmented-item value="all">{{ t.all }}</shy-segmented-item>
          <shy-segmented-item value="unread">{{ t.onlyUnread }}</shy-segmented-item>
        </shy-segmented>
        <button
          shyButton
          type="button"
          size="sm"
          variant="ghost"
          intent="neutral"
          class="tramaki-compact"
          [attr.aria-label]="t.markAllRead"
          [shyTooltip]="t.markAllRead"
          [disabled]="notifications.unread() === 0"
          (click)="notifications.markAllRead()"
        >
          <shy-icon slot="start" name="check2-all" />
          <!-- Texto curto: cabe na mesma linha do filtro; o nome completo fica no aria-label. -->
          <span class="tramaki-wide-label">{{ t.markAllReadShort }}</span>
        </button>
      </div>
      <div class="device">
        <shy-switch
          [checked]="push.state() === 'on'"
          [disabled]="push.busy() || (push.state() !== 'on' && push.state() !== 'off')"
          (checkedChange)="toggleDevice($event)"
          >{{ t.device }}</shy-switch
        >
        <p class="hint shy-small">{{ t.deviceHints[push.state()] }}</p>
      </div>
      @if (notifications.error(); as message) {
        <shy-alert intent="danger">{{ message }}</shy-alert>
      } @else if (notifications.items(); as items) {
        @if (items.length === 0) {
          @if (notifications.onlyUnread()) {
            <shy-empty-state icon="check2-all" [heading]="t.emptyUnread">{{
              t.emptyUnreadText
            }}</shy-empty-state>
          } @else {
            <shy-empty-state icon="bell" [heading]="t.empty">{{ t.emptyText }}</shy-empty-state>
          }
        } @else {
          <ul class="list">
            @for (item of items; track item.id) {
              <li class="item" [class.unread]="!item.read">
                <shy-icon class="kind" [name]="icon(item)" />
                <div class="body">
                  <p class="text">{{ text(item) }}</p>
                  <p class="meta shy-small">
                    {{ item.data.workspaceName }} ·
                    {{ i18n.date(item.createdAt, { dateStyle: 'short', timeStyle: 'short' }) }}
                  </p>
                  @if (isInvitation(item) && item.state === 'pending') {
                    <div class="actions">
                      <button
                        shyButton
                        type="button"
                        size="sm"
                        class="tramaki-compact"
                        [shyTooltip]="t.acceptHint"
                        [loading]="busy() === item.id"
                        [disabled]="busy() !== null"
                        (click)="answer(item, true)"
                      >
                        <shy-icon slot="start" name="check-lg" />
                        <span class="tramaki-wide-label">{{ t.accept }}</span>
                      </button>
                      <button
                        shyButton
                        type="button"
                        size="sm"
                        variant="ghost"
                        intent="neutral"
                        class="tramaki-compact"
                        [shyTooltip]="t.rejectHint"
                        [disabled]="busy() !== null"
                        (click)="answer(item, false)"
                      >
                        <shy-icon slot="start" name="x-lg" />
                        <span class="tramaki-wide-label">{{ t.reject }}</span>
                      </button>
                    </div>
                  } @else {
                    <div class="actions">
                      @if (item.state && item.state !== 'pending') {
                        <shy-badge
                          size="sm"
                          [intent]="item.state === 'accepted' ? 'success' : 'neutral'"
                        >
                          {{ t.states[item.state] }}
                        </shy-badge>
                      }
                      @if (link(item); as target) {
                        <a
                          shyButton
                          size="sm"
                          variant="link"
                          [routerLink]="target"
                          [queryParams]="query(item)"
                          [shyTooltip]="t.openHint"
                          (click)="openTarget(item)"
                          >{{ t.open }}</a
                        >
                      }
                    </div>
                  }
                </div>
                <button
                  shyIconButton
                  type="button"
                  size="sm"
                  variant="ghost"
                  intent="neutral"
                  [label]="item.read ? t.markUnread : t.markRead"
                  [shyTooltip]="item.read ? t.markUnread : t.markRead"
                  (click)="notifications.setRead(item, !item.read)"
                >
                  <shy-icon [name]="item.read ? 'envelope' : 'envelope-open'" />
                </button>
              </li>
            }
          </ul>
        }
      } @else {
        <shy-skeleton variant="text" />
      }
    </shy-drawer>
  `,
  styleUrl: './notifications-panel.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationsPanel {
  private readonly ref = inject(ShyOverlayRef);
  private readonly router = inject(Router);
  private readonly snackbar = inject(SnackbarService);
  protected readonly notifications = inject(NotificationsService);
  protected readonly push = inject(PushService);
  protected readonly i18n = inject(I18n);
  protected readonly busy = signal<string | null>(null);

  protected text(item: AppNotification): string {
    return notificationText(item, this.i18n.t(), this.i18n.locale());
  }

  protected icon = notificationIcon;
  protected link = notificationLink;
  protected query = notificationQuery;
  protected isInvitation = (item: AppNotification) => isInvitationNotification(item.type);

  protected async answer(item: AppNotification, accept: boolean): Promise<void> {
    this.busy.set(item.id);
    const result = await this.notifications.answer(item, accept);
    this.busy.set(null);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    if (!accept) {
      this.snackbar.show(this.i18n.t().notifications.rejected);
      return;
    }
    await this.ref.close();
    await this.router.navigate(['/w', item.data.workspaceSlug]);
  }

  protected async toggleDevice(on: boolean): Promise<void> {
    if (!on) return this.push.disable();
    if (!(await this.push.enable()))
      this.snackbar.show(this.i18n.t().notifications.deviceFailed, { intent: 'danger' });
  }

  protected openTarget(item: AppNotification): void {
    void this.notifications.setRead(item, true);
    void this.ref.close();
  }
}
