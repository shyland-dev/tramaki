import { inject } from '@angular/core';
import { DialogService, SnackbarService } from '@shyland-dev/ui';
import { I18n } from '../i18n/i18n';
import { WikiService } from '../workspaces/wiki.service';

/** Pergunta antes e revoga o link público da página. Devolve se revogou. Chamar no construtor. */
export function injectRevoke() {
  const i18n = inject(I18n);
  const wiki = inject(WikiService);
  const dialogs = inject(DialogService);
  const snackbar = inject(SnackbarService);
  return async (workspaceId: string, pageId: string, title: string): Promise<boolean> => {
    const t = i18n.t().publicLinks;
    const confirmed = await dialogs.confirm({
      title: t.revokeTitle,
      message: t.revokeBody(title),
      confirmLabel: t.revoke,
      cancelLabel: i18n.t().common.cancel,
      intent: 'danger',
    });
    if (!confirmed) return false;
    const { error } = await wiki.revokePublicLink(workspaceId, pageId);
    snackbar.show(error ?? t.revoked, { intent: error ? 'danger' : 'success' });
    return !error;
  };
}
