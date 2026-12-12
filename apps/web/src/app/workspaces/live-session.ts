import { signal } from '@angular/core';
import { HocuspocusProvider } from '@hocuspocus/provider';
import type { AnyExtension } from '@tiptap/core';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import { sessionDocumentName, type CollabSession, type SessionMessage } from '@tramaki/shared';
import * as Y from 'yjs';

/** Pessoa conectada à sessão (presença). */
export interface Peer {
  clientId: number;
  name: string;
  color: string;
  self: boolean;
}

/** Cores do cursor de cada pessoa: contraste bom no tema claro e no escuro. */
const PEER_COLORS = ['#e8590c', '#1c7ed6', '#ae3ec9', '#2f9e44', '#e03131', '#f08c00', '#0c8599'];

export function peerColor(userId: string): string {
  let hash = 0;
  for (const char of userId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return PEER_COLORS[hash % PEER_COLORS.length]!;
}

/** Endereço do collab no mesmo domínio do app (o cookie de login vai junto). */
function collabUrl(): string {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${location.host}/collab`;
}

export type LiveStatus = 'connecting' | 'live' | 'offline';

/**
 * Conexão com uma sessão colaborativa: documento Yjs, provider do Hocuspocus e presença.
 * As edições de todos se juntam sozinhas (Yjs); não existe conflito nem "descartar" aqui.
 */
export class LiveSession {
  readonly status = signal<LiveStatus>('connecting');
  readonly peers = signal<Peer[]>([]);
  /** Edições locais que o collab ainda não confirmou. */
  readonly pending = signal(0);

  private readonly doc = new Y.Doc();
  private readonly provider: HocuspocusProvider;

  constructor(
    readonly session: CollabSession,
    private readonly me: { id: string; name: string },
    /** Só acompanha (sem `staging:write`): o collab também recusa as alterações. */
    readonly readOnly: boolean,
    private readonly handlers: {
      /** A sessão fechou com esta aba conectada (todos tinham saído e ela voltou bem na hora). */
      onClosed: (message: SessionMessage) => void;
      /** O collab recusou a conexão (sessão fechada ou sem permissão). */
      onRejected: (reason: string) => void;
    },
  ) {
    this.provider = new HocuspocusProvider({
      url: collabUrl(),
      name: sessionDocumentName(session.id),
      document: this.doc,
      // A identidade vem do cookie; o token só precisa existir para o servidor pedir autenticação.
      token: 'cookie',
      onSynced: () => this.status.set('live'),
      onStatus: ({ status }) => {
        if (status !== 'connected')
          this.status.set(status === 'connecting' ? 'connecting' : 'offline');
        else if (this.provider?.isSynced) this.status.set('live');
      },
      onUnsyncedChanges: ({ number }) => this.pending.set(number),
      onAwarenessChange: ({ states }) => this.updatePeers(states),
      onAuthenticationFailed: ({ reason }) => this.handlers.onRejected(reason),
      onStateless: ({ payload }) => {
        try {
          const message = JSON.parse(payload) as SessionMessage;
          if (message.type === 'closed') this.handlers.onClosed(message);
        } catch {
          // Mensagem que não é nossa: ignora.
        }
      },
    });
  }

  /** Extensões que ligam o editor ao Yjs e mostram o cursor de cada pessoa. */
  extensions(): AnyExtension[] {
    return [
      Collaboration.configure({ document: this.doc }),
      CollaborationCaret.configure({
        provider: this.provider,
        user: { id: this.me.id, name: this.me.name, color: peerColor(this.me.id) },
      }),
    ];
  }

  /** Estado completo (base64) para o server gerar a revisão ao finalizar. */
  snapshot(): string {
    const bytes = Y.encodeStateAsUpdate(this.doc);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  }

  /** Espera o collab confirmar as edições locais (até `timeoutMs`). */
  async flush(timeoutMs = 5000): Promise<boolean> {
    const start = Date.now();
    while (this.provider.hasUnsyncedChanges || !this.provider.isSynced) {
      if (Date.now() - start > timeoutMs) return false;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return true;
  }

  destroy(): void {
    this.provider.destroy();
    this.doc.destroy();
  }

  private updatePeers(states: { clientId: number; [key: string]: unknown }[]): void {
    const peers = new Map<string, Peer>();
    for (const state of states) {
      const user = state['user'] as { id?: string; name?: string; color?: string } | undefined;
      if (!user?.name) continue;
      const self = state.clientId === this.doc.clientID;
      // A mesma pessoa em duas abas aparece uma vez.
      const key = user.id ?? String(state.clientId);
      if (!peers.has(key) || self)
        peers.set(key, {
          clientId: state.clientId,
          name: user.name,
          color: user.color ?? peerColor(key),
          self: self || key === this.me.id,
        });
    }
    this.peers.set([...peers.values()].sort((a, b) => Number(b.self) - Number(a.self)));
  }
}
