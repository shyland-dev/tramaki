# Arquitetura — Tramaki

Data de referência: 11/12/2026. Versões citadas foram verificadas nessa data e precisam ser reconfirmadas no scaffold.

## 1. Visão geral

```
            ┌──────────────────────────┐
  Browser ──┤ apps/web (Angular PWA)   │
            └──────┬─────────────┬─────┘
          REST/JSON│             │WebSocket (Yjs)
            ┌──────▼──────┐ ┌────▼────────────┐
 Agentes ──►│ apps/server │ │ apps/collab     │
 (MCP HTTP) │ NestJS      │ │ Hocuspocus      │
            │ Better Auth │ │ auth via server │
            └──────┬──────┘ └────┬────────────┘
                   └──────┬──────┘
                    ┌─────▼─────┐
                    │ PostgreSQL│
                    └───────────┘
```

- **server:** fonte da verdade das regras (permissões, promoção, revisões, busca e MCP; billing na Fase 3).
- **collab:** só sincroniza documentos Yjs das sessões ativas. Valida o token de sessão chamando o server (ou verificando o JWT pelo JWKS do Better Auth) em `onAuthenticate`. Persiste o estado Yjs (binário) no Postgres em `onStoreDocument`, com debounce.
- Os dois processos são separados para escalar e reiniciar de forma independente. O Hocuspocus v4 também roda em Bun, Deno e Cloudflare Workers, o que facilita uma migração futura.

## 2. Modelo de domínio

```
Workspace ─┬─ Member (user, role)
           ├─ Space (agrupa páginas; aberto ou restrito a uma lista de pessoas, ADR 0025)
           │    └─ Page (slug, título, árvore via parent_id)
           │         ├─ StagingHead → Revision (último rascunho)
           │         ├─ ProductionHead → Revision (versão oficial)
           │         └─ Revision[] (imutáveis: content_json, content_md, author, origin)
           ├─ Session (Yjs doc vivo e rascunho do Staging, ligado a uma Page, status open|finalized|abandoned)
           ├─ PromotionRequest (page, revision, base, status open|approved|rejected|cancelled, quem pediu e quem decidiu)
           ├─ ProductionHead (tabela production_head: page → revisão publicada)
           └─ AgentToken / OAuth client (escopos MCP)
```

- **Revision.origin:** `session` | `manual` | `mcp` | `import` (`session` = rascunho de sessão congelado numa promoção). Serve para auditoria e para mostrar o que veio de IA.
- **Conteúdo:** ProseMirror JSON (`content_json`) como formato canônico. `content_md` é gerado na gravação, para busca, export e consumo pelos agentes.
- **Diff:** calculado entre revisões (Markdown ou JSON) e exibido na tela de promoção.
- **StagingHead:** é a revisão de maior `number` da página (sem coluna própria). Cada página numera as revisões em sequência (1, 2, 3...).
- **Imutabilidade:** um trigger no banco recusa `UPDATE` e `DELETE` em `revision`. Só o cascade da exclusão física da página (que hoje não acontece: excluir é soft delete) passa.
- **Concorrência no salvamento manual (fora de sessão):**
  - O cliente envia `baseRevisionId`, a revisão que ele carregou. O server trava a página (`SELECT ... FOR UPDATE`) e responde 409 (`code: stale_revision`, com a revisão mais recente e o autor) se a base estiver velha.
  - A tela mostra quem salvou, o diff do que mudou (`GET .../pages/:pageId/diff`) e a comparação com o texto local. A pessoa escolhe salvar o dela como revisão nova (a outra fica no histórico) ou usar a versão nova. Nada é descartado sem decisão.
  - O editor confere revisões novas a cada 30 s: sem alterações locais, carrega a nova sozinho e avisa; com alterações, mostra o mesmo painel.
  - Na sessão colaborativa não há conflito: o Yjs junta as edições em tempo real.

### Administração da instalação

`/api/admin/*` exige admin da instalação (`ADMIN_EMAILS` ou acesso dado por outro admin) e nunca devolve conteúdo de workspace. `instance_user` guarda admin e bloqueio; `instance_event` é a auditoria append-only da instalação. O collab confere o acesso das conexões abertas a cada minuto (ADR 0030).

### Publicar no Git

`GitPublishService` deixa o repositório igual ao Publicado: a cada promoção aprovada (ou página movida, renomeada ou excluída), compara os arquivos esperados com os da branch e manda a diferença num commit ou PR, pela API do provedor (`GitHost`). `git_target` guarda o destino do workspace ou de um space; `git_file`, o que já foi enviado. É só de ida e nunca segura a aprovação (ADR 0032).

### Imagens e anexos

`attachment` guarda o arquivo no Postgres, ligado à página em que foi enviado; o documento só tem o id. `GET /api/attachments/:id` confere o acesso ao space a cada abertura e nunca deixa o arquivo agir como página do app (ADR 0033).

### Auditoria

- A tabela `audit_event` é append-only (trigger `append_only`). Cada evento guarda: ator (usuário, agente ou sistema, com o nome no momento), ação (ex.: `page.created`, `revision.created`, `member.role_changed`), alvo, página relacionada, detalhes (antes e depois, número da revisão, linhas adicionadas e removidas) e data.
- Onde é gravado:
  - spaces e páginas: no controller, depois da escrita;
  - revisões: na mesma transação da revisão;
  - workspace, convites e membros: nos `organizationHooks` do Better Auth (o ator vem de `tryGetCurrentAuthEndpointContext`).
- Leitura em `GET /api/workspaces/:id/activity` (`?pageId=`, `category`, `before`, `limit`), com permissão `staging:read`. Eventos de membros e convites (emails e papéis) só para quem tem `members:manage`.
- A frase de cada evento (`describeAudit`) fica em `packages/shared`, para web e agentes descreverem igual.
- Tela "Atividade" do workspace e painel lateral "Atividade da página" no editor, com o diff de cada revisão.

### Sessões colaborativas

Ver o ADR 0008.

- Tabela `collab_session` (`open | finalized | abandoned`), no máximo uma aberta por página (índice único parcial). Guarda o Yjs completo (`ydoc`, bytea), o conteúdo em `content_json` e `content_md`, o Markdown do início (`start_md`) e quem editou (`editor_ids`).
- **Rascunho do Staging:** é o conteúdo da sessão mais recente da página. `GET .../pages/:pageId/staging` devolve `{ page, revision, draft }`.
- **Abrir (automático):** quem tem `staging:write` abre a página e a tela chama `POST /api/workspaces/:id/pages/:pageId/session`. Quem chega depois entra na mesma sessão; quem só lê acompanha em `readOnly`. A sessão nova continua do Yjs da anterior, se ele for mais novo que a revisão mais recente; senão, parte da revisão (`documentToYUpdate`).
- **Collab (Hocuspocus):** documento `session:<id>`, WebSocket em `/collab`, no mesmo domínio para o cookie de login ir junto.
  - No `onAuthenticate`, o collab repassa o cookie ao server (`GET /api/collab/sessions/:id/access`), que decide quem entra.
  - Grava com debounce (2 s; no máximo 10 s), só enquanto a sessão está aberta: o Yjs, o JSON e o Markdown (`yUpdatesToDocument` e `toMarkdown`) e quem editou.
- **Tempo real:** as edições de todos se juntam pelo Yjs (sem conflito nem "descartar"), com presença (avatares) e cursor com o nome de cada pessoa (`@tiptap/extension-collaboration` e `-caret`, MIT).
- **Fechar (automático):** quando a última conexão cai, o collab espera `COLLAB_CLOSE_DELAY_SECONDS` (padrão 30 s; reconectar cancela) e chama `POST /api/internal/collab/sessions/:id/close` com o header `x-tramaki-collab-secret` (`COLLAB_SECRET`, o mesmo no server e no collab). Fechar **não** gera revisão. Ao subir e a cada `COLLAB_SWEEP_MINUTES` (padrão 10), o collab varre as sessões abertas sem ninguém conectado e sem fechamento agendado (queda do collab, falha ao fechar ou sessão aberta sem conexão) e fecha do mesmo jeito.
- **Salvamento manual com sessão aberta:** `409 session_open`. A edição entra pela sessão.
- **Auditoria:** `session.started` e `session.finalized` (ator de sistema "Sessão ao vivo", com quem editou e as linhas mudadas). O diff da sessão fica em `GET /api/workspaces/:id/sessions/:id/diff` e aparece no feed de atividade.

### Publicação (Staging → Produção)

Ver o ADR 0009.

- **Nomes na interface (#153):** as telas chamam o Staging de **Rascunho**, a Produção de **Publicado** e a fila de pedidos de **Aprovações**. Muda só o texto exibido: código, rotas, API, tools MCP e esta documentação continuam usando Staging, Produção e promoção.

- **Pedir:** `POST /api/workspaces/:id/pages/:pageId/promotions` (`promotion:request`, mensagem opcional). O rascunho mais novo que a última revisão vira revisão (`origin=session`). Um pedido aberto por página; um pedido novo substitui o anterior.
- **Ler:** `GET .../promotions?status=open|approved|rejected|cancelled|all&pageId=` e `GET .../promotions/:id`, com o diff contra a Produção atual (pedido aberto) ou contra a base (pedido decidido). `GET .../pages/:pageId/staging` traz `production` e o `promotion` aberto.
- **Decidir:** `POST .../promotions/:id/approve | reject` (`promotion:approve`, só pessoas, comentário opcional) e `cancel` (quem pediu ou um revisor). Aprovar grava `production_head` na mesma transação do pedido e da auditoria; revisão igual ou mais velha que a publicada dá `409 promotion_outdated`.
- **Web:** botão "Enviar para aprovação" na página, aba "Aprovações" (fila e detalhe com o diff) e a linha "Publicada: revisão #N".
- **Leitura da Produção:** `GET .../pages/:pageId/production` (`production:read`) devolve a revisão publicada, quem aprovou e quando, com `ETag` (hash da revisão publicada, título e slug) e `Cache-Control: private, no-cache`; `If-None-Match` igual responde 304. `GET .../production` lista as páginas publicadas (selo na árvore).
- **Web:** cada página tem três visões (`app-page-views`): Staging (editor, `/p/:id`), Produção (só leitura, `/p/:id/prod`) e Histórico (`/p/:id/history`: revisões com origem, autor, selo "Publicada", diff com a anterior e o texto de qualquer versão). O texto só para leitura usa `app-document-view` (mesmo schema e tipografia do editor, classe global `.tramaki-sheet`).

### Índice global (mapa)

- `GET /api/workspaces/:id/index` (JSON) e `GET /api/workspaces/:id/index.md` (Markdown), com `staging:read`. Para cada página: caminho, resumo (primeiro parágrafo), assuntos (títulos internos, `outlineOf` no shared), ligações (cita e é citada por, de `page_link` e dos `[[Título]]` em texto), publicação e última mudança. A página usa o Staging atual: o rascunho da sessão mais recente, se for mais novo que a última revisão.
- Os rótulos dos links passam pelo título atual antes do resumo. Ao fechar a sessão ao vivo, o server refaz `page_link` a partir do rascunho (`RevisionsService.syncLinks`), então "Mencionada em" e o índice não esperam a publicação.
- Web: aba "Mapa" (árvore com subpáginas em `<details>`, busca por título, assunto e resumo, "Copiar para IA" e "Baixar index.md"). Na Fase 2 o mesmo índice vira resource MCP.

### Links entre páginas

- Nó `pageLink` no schema do editor (`packages/shared/src/editor/page-link.ts`): guarda o id da página, então sobrevive a renomear e mover. No Markdown vira `[[Título]]`, como no Obsidian.
- Ao salvar uma revisão, o server troca o rótulo de cada link pelo título atual (só páginas do mesmo workspace) e refaz a tabela `page_link` (origem → destino) na mesma transação. Link para página de outro workspace não entra na tabela nem recebe título.
- `GET /api/workspaces/:id/pages/:pageId/backlinks` alimenta o painel "Mencionada em"; `GET /api/workspaces/:id/pages` lista todas as páginas (sugestões e links quebrados).
- No editor: digitar `[[` (ou o botão da toolbar) abre a lista de páginas (`@tiptap/suggestion`, MIT). O link mostra o título atual, abre a página no clique e aparece riscado quando a página foi excluída.
- **`[[Título]]` antes de a página existir:** ao salvar, fica como texto no documento. Quando uma página com esse título existir (criada, renomeada, importada ou restaurada), ele passa a valer como link na leitura: no editor, na Produção, no Histórico, em "Mencionada em" e no índice (`pageTitleResolver` e `withTitleLinks` no shared). Nada é gravado na página que cita: a revisão é imutável, o histórico não ganha ruído e o `version` lido por um agente continua valendo. Não diferencia maiúsculas; título repetido vale o do mesmo space e, se ainda for ambíguo, continua texto. Só entram páginas que a pessoa vê (ADR 0025). Por ser pelo título, esse link se desfaz se a página for renomeada; vira link por id quando o `update_page` salva a página de novo.
- A `page_link` é a base do índice global para agentes (#40).

### Papéis

| Papel        | Ler Prod | Ler/editar Staging | Abrir sessão | Aprovar promoção | Gerenciar |
| ------------ | -------- | ------------------ | ------------ | ---------------- | --------- |
| viewer       | ✓        | ler                | –            | –                | –         |
| editor       | ✓        | ✓                  | ✓            | –                | –         |
| reviewer     | ✓        | ✓                  | ✓            | ✓                | –         |
| admin/owner  | ✓        | ✓                  | ✓            | ✓                | ✓         |
| agente (MCP) | ✓        | ✓ (escopo)         | –            | **nunca**        | –         |

- A matriz fica em `packages/shared/src/roles.ts`, usada pelo server e pelo web. Admin e dono podem **tirar** permissões de viewer, editor e reviewer por workspace (`role_restriction`, ADR 0031): as permissões efetivas vêm do `WorkspaceAccess`, e o `can(role, permission)` estático só aceita as que nunca mudam. O papel `owner` só existe pela criação do workspace: convite e troca de papel não atribuem owner.
- Escopo: toda rota de domínio fica sob `/api/workspaces/:workspaceId/...` e passa pelo `WorkspaceAccess` do server. Quem não é membro recebe 404; membro sem permissão, 403.
- Spaces e páginas: a árvore usa `parent_id` (filhos de página excluída somem junto). O slug é único entre os itens não excluídos do space (índice único parcial), então excluir libera o slug. "Excluir" é soft delete (`deleted_at`) da página e de toda a subárvore; excluir um space exige `workspace:manage`, leva junto todas as páginas dele e cancela os convites pendentes (na interface, space com páginas pede o nome digitado).
- Workspaces, membros e convites usam o plugin `organization` do Better Auth (ADR 0003). Sem SMTP, o admin copia o link do convite (`/invite/:id`, válido por 48 horas).
- Email por SMTP opcional (ADR 0004). Na cloud, o envio usa o SMTP do Cloudflare Email Service a partir de `noreply@tramaki.com` (ADR 0010).

## 3. Fluxos principais

1. **Sessão → Staging:** quem pode editar abre a página e a sessão ao vivo abre sozinha (ou a pessoa entra na que já está aberta). O collab grava o rascunho (Yjs, JSON e Markdown) enquanto as pessoas editam. Quando a última sai, a sessão fecha sozinha e o rascunho fica no Staging, sem revisão.
2. **Staging → Produção:** um editor clica em "Enviar para aprovação", o que congela o rascunho numa Revision imutável e abre a PromotionRequest (como um pull request). Um reviewer vê o diff na aba "Aprovações" e aprova ou recusa. Na aprovação, o ProductionHead aponta para a revisão aprovada, numa transação única.
3. **Leitura da Produção:** é servida pela API com cache (ETag) e pode ficar offline na PWA (IndexedDB). A sincronização da wiki continua por pull e cache, sem WebSocket.
4. **Agente:** o agente autentica via OAuth (MCP), lê páginas, cria ou atualiza rascunhos em Staging (gera Revision com `origin=mcp`) e pode abrir uma PromotionRequest.
5. **Telas ao vivo (ADR 0018):** com um workspace aberto, o web escuta `GET /api/workspaces/:id/events` (Server-Sent Events, só membros). Cada evento de auditoria vira um aviso `change` com a categoria (`pages`, `members`, `promotions`, `revisions`, `workspace`), sem conteúdo; a tela recarrega pela API o que mostra. Os avisos ficam na memória do processo do server.
6. **Notificações (ADR 0028):** nas telas logadas, o web escuta `GET /api/me/events` (Server-Sent Events, por pessoa), que só avisa que há novidade; a lista vem de `GET /api/me/notifications` e fica na tabela `notification`.
7. **Autoria (ADR 0029):** o rascunho e cada revisão guardam, junto com o texto, quem editou cada palavra por último (`blame`, trechos compactados). Na sessão ao vivo, o collab credita o que chegou à conexão autenticada de quem enviou, só na hora de gravar. A tela lê em `GET .../pages/:id/staging/blame` e `.../production/blame`, com as permissões de cada camada.

## 4. Auth

- **Better Auth** com email/senha e social providers: GitHub, Google e Microsoft.
- **Plugin `mcp()`** (junto do plugin JWT): transforma o server em OAuth 2.1 authorization server e protected resource para clientes MCP. Ele suporta o perfil da spec 2026-07-28 quando combinado com Client ID Metadata Documents (`@better-auth/cimd`). Não registrar também `oauthProvider()` no mesmo app.
- Clientes MCP só por CIMD (sem DCR), só `authorization_code` com PKCE e `refresh_token`. Login e consentimento são telas do web (`/login` e `/consent`); os metadados ficam em `/.well-known/oauth-*` na raiz. O MCP só liga com HTTPS (ou `localhost`). Ver ADR 0012.
- Integração NestJS: `@thallesp/nestjs-better-auth`, que funciona só com Express (não usar Fastify).
- No self-host, os providers sociais são opcionais e ativados por variável de ambiente. Sem configuração, só email/senha.

## 5. MCP

- Endpoint `POST /mcp` (Streamable HTTP), stateless, alvo spec 2026-07-28 (clientes 2025 pelo fallback stateless do SDK). Token OAuth validado pelo `requireMcpAuth`; origem de browser diferente da `PUBLIC_URL` recebe 403. Ver ADR 0013.
- **Tools:** `list_workspaces`, `get_workspace_map`, `read_page` (stage: staging|production), `list_revisions`, `create_page`, `update_page` (exige o `version` lido) e `request_publication`. `search_pages` usa a busca full-text ou, com `mode: "semantic"`, a semântica (seção 6).
- O agente lê e escreve Markdown (`fromMarkdown`/`toMarkdown`); `[[Título]]` liga páginas e `@[Nome]` menciona pessoas (ADR 0028).
- Escopos OAuth: `wiki:read`, `wiki:draft`, `promotion:request`. Não existe escopo nem tool para aprovar promoção ou editar a Produção.
- Com sessão ao vivo aberta, o agente só lê. Toda escrita vira revisão `origin=mcp` com auditoria do ator `agent`.
- **Apps conectados:** a aba Integrações do workspace (ADR 0019) mostra a URL do MCP, o passo a passo por cliente (`docs/mcp.md`) e os apps que a pessoa autorizou. Desconectar apaga o consentimento e os tokens; o `/mcp` exige consentimento vigente, então o corte vale na hora, mesmo com o JWT ainda dentro da validade.
- **Exposição (cloud):** de fora, só `/mcp`, a descoberta OAuth e token/revoke/JWKS; a interface e a autorização ficam na LAN/VPN (ADR 0015). Rate limit por agente (`MCP_RATE_LIMIT`, 429) e log de cada pedido sem token nem conteúdo. Resources `tramaki://` ficam para depois.

## 6. Busca

- MVP: Postgres full-text em tempo de consulta, por workspace, sobre o conteúdo atual de cada camada (Staging: rascunho mais novo ou revisão atual; Produção: `production_head`). Dicionário `portuguese`, acentos removidos com `translate` (sem extensão), termos por prefixo, título pesando mais que o conteúdo (ADR 0014).
- Exposta em `GET /api/workspaces/:id/search`, na aba Busca do workspace e na tool MCP `search_pages`.
- Se o volume pedir, vira uma tabela de índice com GIN atualizada no fechamento da sessão e na promoção, sem mudar a API.
- **Busca semântica** (ADR 0027): modelo local `paraphrase-multilingual-MiniLM-L12-v2` (ONNX, no próprio server) e pgvector.
  - Trechos de cada página por camada em `page_chunk`, reindexados quando a auditoria avisa que a página mudou, mais uma varredura na subida.
  - `?mode=semantic` na API, o alternador "Palavras | Significado" na aba Busca e `mode` na tool `search_pages`.
  - `SEMANTIC_SEARCH=false` desliga. A imagem do server é Debian slim por causa do runtime nativo.

## 7. PWA e offline

- `@angular/service-worker` para o app shell, só no build de produção (`ngsw-config.json`). O JS, o CSS, o `index.html`, o manifesto e `/brand` são baixados na instalação; fontes e imagens entram no cache no primeiro uso. `/api` e `/collab` ficam fora da navegação do worker.
- Manifesto em `apps/web/public/manifest.webmanifest`, com ícones PNG (192, 512 e maskable 512) e `apple-touch-icon` em `packages/brand/assets`, gerados a partir do `favicon.svg` e do `icon-maskable.svg` (render no Chromium).
- O nginx serve `ngsw-worker.js`, `ngsw.json`, `safety-worker.js` e o manifesto com `no-cache`; sem isso o app não perceberia um deploy novo.
- Bundle inicial mínimo (ADR 0016): o código eager (`main.ts`, `app.ts`, `app.config.ts`, `app.routes.ts`) não importa a lib de UI; todas as telas, os ícones e a auth vêm de uma rota-pai lazy (`app.lazy-routes.ts`). Budget com aviso em 400 kB.
- Versão nova: aviso "Atualizar" (recarrega na hora que a pessoa escolher). Queda de rede: aviso fixo até a conexão voltar.
- Sem rede ao abrir, o `authGuard` manda para a tela "Sem conexão" (`/offline`) em vez do login: falha de rede ou 5xx não é "deslogado".
- **Produção offline (ADR 0021):** o publicado de cada workspace aberto online fica no IndexedDB, até cerca de 25 MB de texto por workspace, e vale por 30 dias depois da última vez que o server confirmou a sessão.
- **Rascunho offline (ADR 0024):** as páginas de Staging já abertas online no aparelho podem ser editadas sem rede, no mesmo prazo de 30 dias. O documento Yjs fica no mesmo IndexedDB da Produção offline, sem `y-indexeddb`. Na volta, as edições entram na sessão ao vivo; se a página ganhou uma revisão nova nesse meio-tempo, a versão offline vira uma página irmã. Criar página e pedir publicação exigem conexão.

## 8. Self-host vs Cloud

- O código é o mesmo. Na Fase 3, `DEPLOY_MODE=selfhost|cloud` vai controlar billing, limites e onboarding (ainda não implementado).
- Self-host: `compose.yaml` com `web` (nginx servindo o build), `server`, `collab`, `postgres` e `backup` (ADR 0035), usando as imagens versionadas do GHCR (ADR 0011). Só o web publica porta; HTTPS pelo proxy do cliente ou pelo `compose.caddy.yaml`. Guia em `docs/self-host.md`. Precisa rodar sem internet, exceto pelos OAuth providers opcionais (e o pull das imagens).
- Cloud: multi-tenant (um workspace por cliente, isolado por `workspace_id`), billing com Stripe, já decidido e ainda não implementado (ADR 0023).
- Imagens multi-arch (`linux/amd64` e `linux/arm64`), porque a cloud começa num Raspberry Pi 5.

## 9. Licença

- AGPL-3.0 no repositório inteiro. Quem oferecer o Tramaki modificado como serviço precisa publicar o código.
- CLA (ex.: CLA Assistant no GitHub) para manter a opção de licenciamento comercial ou dual license.
- Validar com advogado antes do lançamento público.

## 10. Landing page e domínio

- Domínio oficial: `tramaki.com`. A landing fica na raiz do domínio; os endereços da cloud e da API são definidos na Fase 3.
- `apps/landing`: Angular 22 com SSG (`outputMode: 'static'`). Todas as rotas são pré-renderizadas no build, sem servidor Node em produção; o HTML já sai com o conteúdo, o que importa para SEO.
- Idiomas: pt-BR (`/`) e inglês (`/en`), com `hreflang` e URL canônica por página. A URL base vem de variável de ambiente no build (padrão `https://tramaki.com`).
- SEO: meta tags, Open Graph/Twitter, JSON-LD, `sitemap.xml` e `robots.txt` gerados no build; Lighthouse ≥ 95 verificado no CI.
- Separada do `apps/web` porque o app é uma PWA autenticada, renderizada no cliente, e a landing precisa de HTML estático e indexável.
- UI com `@shyland-dev/ui`, como todo front-end da SHYLAND DEV.

## 11. Riscos conhecidos

- **Conversão Yjs ↔ ProseMirror** na finalização: usar `@hocuspocus/transformer` ou `y-prosemirror` e testar bem com schemas de extensões customizadas.
- **Recursos do Pi** na fase cloud: limitar conexões por workspace no collab e monitorar memória.
- **Extensões Tiptap pagas:** checar a licença de cada extensão antes de adicionar.
- **Nome "Tramaki"** (trama + wiki): o domínio escolhido é `tramaki.com` (registro a confirmar). Em 12/12/2026 estavam livres tramaki.com, tramaki.net e tramaki.dev na Cloudflare, sem pacote no npm, sem repositório no GitHub e sem app encontrado em busca. Ainda falta consultar marca no INPI e no USPTO antes de investir em branding.
