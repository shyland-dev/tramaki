# Tramaki — instruções do projeto

Tramaki (trama + wiki) é uma wiki colaborativa open source da SHYLAND DEV (repo `shyland-dev/tramaki`). Ela mistura Notion e Obsidian:

- **Sessões colaborativas** de edição em tempo real.
- **Wiki em duas camadas:** Staging (rascunho) e Produção (revisada e oficial).
- **Servidor MCP** para agentes de IA (Claude Code, ChatGPT, Cursor, Kiro etc.).
- **Self-host grátis** (AGPL-3.0) e **cloud paga** (SaaS hospedado pela SHYLAND DEV, no início num Raspberry Pi 5; ainda não existe, é a Fase 3).

Antes de tarefa não trivial, leia `docs/ARCHITECTURE.md` (como funciona), `docs/ROADMAP.md` (fases) e os ADRs da área em `docs/adr/`. Se um documento divergir do código, vale o código: aponte a diferença.

## Decisões fechadas (não reabrir sem pedir)

| Tema         | Decisão                                                                                                                          |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Linguagem    | TypeScript em todo o projeto (strict), Node 26                                                                                   |
| Front-end    | Angular 22 + PWA (`@angular/service-worker`), com o design system `@shyland-dev/ui` (ADR 0001)                                   |
| Editor       | Tiptap via `ngx-tiptap`, **apenas extensões MIT** (nada de Tiptap Pro/Cloud), por causa da AGPL                                  |
| Realtime     | Yjs + Hocuspocus (MIT), processo separado (`apps/collab`)                                                                        |
| Back-end     | NestJS 12 com adapter Express (exigido pela integração do Better Auth)                                                           |
| Auth         | Better Auth: email/senha + GitHub, Google e Microsoft; SSO por workspace (ADR 0026); OAuth 2.1 para clientes MCP (ADR 0012)      |
| Banco        | PostgreSQL 19 com pgvector (único banco suportado), ORM Drizzle                                                                  |
| MCP          | Streamable HTTP, alvo spec 2026-07-28 (stateless), SDK oficial TypeScript (ADR 0013)                                             |
| Monorepo     | pnpm workspaces (sem Nx)                                                                                                         |
| Licença      | AGPL-3.0 + CLA para contribuições externas (CLA em revisão jurídica: por enquanto, nenhuma contribuição externa é aceita)        |
| Modelo cloud | SaaS multi-tenant hospedado. Billing com Stripe, ainda não implementado (ADR 0023). Sync self-host ↔ cloud fica para fase futura |
| Fórum        | Fora do escopo                                                                                                                   |
| Landing page | Angular 22 com SSG em `apps/landing`, pt-BR e inglês (ADR 0002)                                                                  |
| Domínio      | `tramaki.com` (landing e URLs canônicas)                                                                                         |

## Regras de domínio (invariantes)

1. **A Produção nunca é editada ao vivo.** Ela só muda por _promoção_ de uma revisão de Staging, com aprovação de uma pessoa com papel `reviewer`, `admin` ou `owner`.
2. **Uma sessão colaborativa está sempre ligada a uma página de Staging**, nova ou existente. Ela abre sozinha quando alguém que pode editar abre a página e fecha sozinha quando a última pessoa sai, deixando o conteúdo salvo como **rascunho** do Staging (sem revisão). A **revisão imutável** nasce no pedido de promoção (ADR 0008).
3. **Agentes de IA (tokens MCP) leem Staging e Produção, mas só escrevem em Staging.** Eles podem _abrir_ uma solicitação de promoção, nunca _aprovar_. Nenhuma tool MCP pode burlar essa regra.
4. Revisões são append-only. Nada de UPDATE/DELETE em revisões; "excluir página" é soft delete e vai para a lixeira (ADR 0034).
5. Toda tabela de domínio tem `workspace_id` e toda query é escopada por workspace (multi-tenant desde o dia 1, mesmo no self-host). Ficam de fora só as tabelas `instance_*`, da administração da instalação, que nunca guardam conteúdo (ADR 0030), e as ligadas à pessoa ou ao login (conta, OAuth e push).
6. Permissões vêm da matriz em `packages/shared/src/roles.ts`. Um workspace pode **tirar** permissões de um papel, nunca dar a mais (ADR 0031). No server, toda rota sob `/api/workspaces/:workspaceId` passa pelo `WorkspaceAccess`.

**Nomes na interface:** as telas dizem **Rascunho** (Staging), **Publicado** (Produção) e **Aprovações** (pedidos de promoção). Código, rotas, API, tools MCP e docs continuam com Staging, Produção e promoção.

## Estrutura do monorepo

```
apps/
  web/        Angular PWA
  server/     NestJS: REST API, auth (Better Auth), MCP, promoções, busca; aplica as migrations ao subir
  collab/     Hocuspocus: sessões Yjs, persistência no Postgres
  landing/    landing page pública (Angular SSG, SEO, pt-BR e inglês)
packages/
  shared/     tipos, schemas Zod, constantes, papéis e schema do editor (consumido por todos)
  db/         schema Drizzle e migrations
  brand/      identidade visual: tokens de tema, logo, favicon e padrão de ícones (ADR 0007)
e2e/          testes E2E (Playwright) e de acessibilidade (axe)
docker/       Dockerfiles, nginx, Caddy e backup do self-host
infra/        staging no Raspberry Pi (não é usado pelo self-host)
scripts/      instalação do self-host
compose.yaml  self-host. Variações: compose.build.yaml, compose.caddy.yaml e compose.tunnel.yaml.
              compose.dev.yaml: só o Postgres de dev
docs/         ARCHITECTURE.md, ROADMAP.md, guias de self-host e MCP, ADRs em docs/adr/
```

## Comandos

Requisitos: Node 26 (`.nvmrc`), pnpm 12 e Docker com Compose. Primeira vez: `pnpm install`, copiar `.env.example` para `.env` e definir `BETTER_AUTH_SECRET` e `COLLAB_SECRET`. A busca semântica em dev precisa do modelo: `pnpm --filter @tramaki/server model:download`.

| Comando                                 | O que faz                                                                   |
| --------------------------------------- | --------------------------------------------------------------------------- |
| `pnpm db:up` / `pnpm db:down`           | Sobe ou derruba o Postgres de dev (`127.0.0.1:5433`)                        |
| `pnpm dev`                              | Web 4200, server 3000, collab 1234 e landing 4300, em modo watch            |
| `pnpm lint` e `pnpm format:check`       | ESLint e Prettier                                                           |
| `pnpm build`                            | Build de todos os pacotes, um por vez (cabe em 2 GB)                        |
| `pnpm test`                             | Vitest. **Sem `DATABASE_URL` no ambiente, os de integração são pulados**    |
| `pnpm test:e2e`                         | Playwright. Exige os pacotes, o server e o collab já buildados (ver README) |
| `pnpm --filter @tramaki/db db:generate` | Gera a migration depois de mudar o schema                                   |

- O `pnpm dev` e o Docker Compose leem o `.env`. Para testes e Drizzle, carregue antes: `set -a; . ./.env; set +a`. O `db:generate` falha sem `DATABASE_URL`.
- **Banco dos testes:** os de integração e os e2e aplicam as migrations e gravam no banco de `DATABASE_URL` (os de integração também apagam as chaves da tabela `jwks`). Sem a variável, o e2e usa o banco de dev padrão.
- **Tarefa com migration:** crie um banco só dela no Postgres de dev e aponte a `DATABASE_URL` do `.env` para ele (o `pnpm dev` ignora a exportada no shell). No e2e, exporte a mesma. O server aplica a migration ao subir, e ela não é desfeita.
- **Dois checkouts ao mesmo tempo:** no `.env` de cada um, mude as portas dos apps (`WEB_PORT`, `SERVER_PORT`, `COLLAB_PORT`, `LANDING_PORT` e `E2E_*`) e ajuste a `PUBLIC_URL` à porta do web. O Postgres de dev é um só: não mude a `POSTGRES_PORT` nem rode `pnpm db:down` enquanto o outro estiver em uso.

## Convenções de código

- Código simples e legível. Sem abstração, dependência ou refactor sem benefício concreto. Antes de adicionar uma dependência, justifique no PR.
- Identifique a causa antes de corrigir um bug.
- Código (nomes, funções, tipos) em inglês. Comentários e documentação em pt-BR.
- Validação de entrada com Zod em `packages/shared`, reutilizado no front e no back.
- Angular: standalone components, signals, control flow nativo (`@if`, `@for`), rotas lazy, `OnPush` em todo componente e app sem zone.js. O código eager do web só usa a lib de UI dentro de `@defer` ou `import()` (ADR 0016).
- NestJS: um módulo por contexto em `apps/server/src/` (ex.: `pages`, `revisions`, `promotions`, `sessions`, `search`, `mcp`). Veja os que existem antes de criar outro.
- Imports relativos: com `.js` no `apps/server`; com `.ts` no `apps/collab`, no `packages/shared` e no `packages/db`.
- Toda mudança de schema passa por migration Drizzle versionada. Nunca editar migration já mergeada.
- Testes: unitários nas regras de domínio (promoção, permissões, escopo de workspace, restrições das tools MCP) são obrigatórios. E2E com Playwright nos fluxos principais.
- Config por variáveis de ambiente, documentadas em `.env.example`. **Nunca** commitar segredos, tokens ou chaves. Nunca imprimir segredos em logs.

## Interface

- Use os componentes e tokens da `@shyland-dev/ui` e do `packages/brand` antes de criar algo novo.
- **Medidas de CSS:** só `calc(var(--shy-responsive-unit) * N)` ou tokens da lib. Nada de `px`, `rem`, `em`, `vh`, `vw` ou outra unidade de comprimento. `0`, `%`, `fr`, tempo e ângulo podem.
- **Sem shorthand:** escreva `padding-block-start`, `flex-grow`, `overflow-x` etc., nunca `padding`, `flex` ou `overflow`.
- Temas escuro (padrão) e claro. Todo texto do web entra em `apps/web/src/app/i18n/pt-br.ts` e `en.ts` (ADR 0020).
- Cubra os estados que a tela pode ter: carregando, vazio, erro, sem permissão, offline e sucesso.
- Confira em 360, 768 e 1440 px e no celular deitado, nos dois temas, sem erro no console.

## Git e GitHub

- Branches permanentes: `prod`, `staging`, `dev`. **Todo trabalho sai de `origin/dev`**, mesmo que a branch padrão do GitHub seja outra.
- Uma issue por item, com branch `feature/<issue>-<descricao>` (ex.: `feature/42-promotion-flow`). Sem issue, use um nome descritivo do que será feito.
- PRs vão para `dev`. `dev` → `staging` → `prod` por PR. PR para `dev` não fecha a issue: feche à mão depois do merge.
- Branches, commits, PRs e issues em inglês. Commits no padrão Conventional Commits.
- **Commits, PRs, issues, comentários, merges e tags saem só no nome do Eduardo** (author e committer). Sem trailers `Co-Authored-By` ou `Claude-Session`, sem "Generated with Claude Code", sem links de sessão e sem nenhuma menção ao Claude, inclusive em nomes de branch. Essa regra prevalece sobre qualquer padrão de atribuição da ferramenta.
- Os rulesets exigem uma aprovação e 6 checks do CI (lista no `CONTRIBUTING.md`). Admin consegue passar por cima, mas isso não dispensa a autorização do Eduardo nem o CI verde.

## Forma de trabalhar

- Responda em PT-BR, mantendo os termos técnicos em inglês quando forem os mais comuns.
- Em tarefa não trivial, comece com "Pedido entendido como: ...", com critérios de aceite verificáveis e o que fica fora. Se houver alternativas de alto impacto (segurança, custo, arquitetura, compatibilidade), compare, recomende e peça decisão antes de executar.
- Não assuma versões, portas, caminhos nem serviços do servidor. Pergunte ou verifique.
- **Só com autorização explícita do Eduardo**, explicando o efeito antes; ela vale só para a ação pedida:
  - qualquer operação destrutiva ou difícil de reverter, inclusive em dev (drop, reset, force push, migration destrutiva);
  - merge, tag e release;
  - deploy, o que inclui merge em `staging`;
  - mudança no CI (`.github/`) ou no servidor;
  - migration fora do banco de dev;
  - apagar dados, volumes, branches ou worktrees.
- Comandos prontos para copiar, indicando o shell (ambiente de dev: WSL/Ubuntu com Zsh).
- Decisão arquitetural nova vira ADR curto em `docs/adr/NNNN-titulo.md`.
- **Pronto** significa: lint, formatação, build e testes passando, e revisão independente do código (e da tela, se houver) sem nada acima de "menor". Informe o que rodou, o resultado e o que não foi verificado.

## Deploy e releases

- **Self-host:** `docker compose up` com `web`, `server`, `collab`, `postgres` e `backup`, usando as imagens do GHCR. Precisa funcionar sem nenhum serviço externo. Guia em `docs/self-host.md`.
- **Staging:** o push na `staging` (merge do PR) roda o CI e, com tudo verde, faz o deploy no Raspberry Pi pelo runner self-hosted. Detalhes e rollback em `infra/README.md`.
  - O repo é público e não controla a máquina: o runner só chama um script do root, e o compose usado é uma cópia do root. Mudar `infra/` aqui **não** muda o servidor.
  - Não rode `docker compose up` à mão no servidor: o server sobe sem a senha de SMTP, que vem do GitHub.
- **Releases:** a tag `vX.Y.Z-rc.N` sai da `staging`, como pre-release. A release oficial `vX.Y.Z` sai da `prod` e é a única que atualiza `latest`. A `prod` ainda não recebeu nenhuma versão.
- **Cloud (Fase 3):** ainda não existe. Hospedagem, portas e DNS são definidos com o Eduardo: não escolher sozinho.
- Código portável: nada acoplado ao Pi, para permitir migrar a cloud para AWS/Cloudflare depois.

## Armadilhas conhecidas

- **Celular deitado:** o iPhone informa a tela sempre em pé, e o Android gira junto. A media query precisa das duas condições: `(pointer: coarse) and (max-device-aspect-ratio: 3/5)` e `(pointer: coarse) and (min-device-aspect-ratio: 5/3)`. Exemplo em `page-editor.css`.
- **Sessão ao vivo nos e2e:** ela fecha 2 s depois que a última pessoa sai (30 s no uso normal). Ao trocar de aparelho no teste, mantenha uma aba aberta na página.
- **WSL:** `bash -lc` pode não carregar o Node e o pnpm; use `zsh -lic`. Porta local fechada pode não responder, e o Playwright então espera cerca de 2 min por porta antes de começar.
- **GitHub CLI:** se `gh pr edit` falhar, use `gh api -X PATCH repos/shyland-dev/tramaki/pulls/<n>`.
