import { TestBed } from '@angular/core/testing';
import { AUTH_CLIENT, type TramakiAuthClient } from '../auth/auth-client';
import { genericError } from '../auth/auth-errors';
import { CurrentWorkspace } from './current-workspace';
import { invitationLink, WorkspaceService } from './workspace.service';

const workspace = { id: 'w1', name: 'Docs', slug: 'docs', members: [], invitations: [] };

function setup(org: Record<string, unknown>) {
  TestBed.configureTestingModule({
    providers: [
      { provide: AUTH_CLIENT, useValue: { organization: org } as unknown as TramakiAuthClient },
      CurrentWorkspace,
    ],
  });
  return { service: TestBed.inject(WorkspaceService), current: TestBed.inject(CurrentWorkspace) };
}

describe('WorkspaceService', () => {
  it('traduz erros conhecidos do plugin e cai na mensagem genérica', async () => {
    const { service } = setup({
      create: async () => ({ data: null, error: { code: 'ORGANIZATION_ALREADY_EXISTS' } }),
      inviteMember: async () => ({ data: null, error: { code: 'ALGO_NOVO' } }),
    });
    expect(await service.create('Docs', 'docs')).toEqual({
      error: 'Já existe um workspace com esse endereço.',
    });
    expect(await service.invite('w1', 'a@example.com', 'editor')).toEqual({
      error: genericError(),
    });
  });

  it('monta o link do convite com a origem do app', () => {
    expect(invitationLink('abc', 'https://wiki.example.com')).toBe(
      'https://wiki.example.com/invite/abc',
    );
  });
});

describe('CurrentWorkspace', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('carrega o workspace e as permissões do papel', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(
          JSON.stringify({ workspaceId: 'w1', role: 'editor', permissions: ['staging:write'] }),
        ),
    );
    const { current } = setup({
      getFullOrganization: async () => ({ data: workspace, error: null }),
    });
    await current.load('docs');
    expect(current.detail()?.name).toBe('Docs');
    expect(current.can('staging:write')).toBe(true);
    expect(current.can('members:manage')).toBe(false);
  });

  it('quem não é membro vê erro e nenhuma permissão', async () => {
    const { current } = setup({
      getFullOrganization: async () => ({ data: null, error: { status: 403 } }),
    });
    await current.load('docs');
    expect(current.error()).toContain('não é membro');
    expect(current.can('production:read')).toBe(false);
  });
});
