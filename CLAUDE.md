# Tramaki — instruções do projeto

Tramaki (trama + wiki) é uma wiki colaborativa open source da SHYLAND DEV (repo `shyland-dev/tramaki`). Ela mistura Notion e Obsidian:

- **Sessões colaborativas** de edição em tempo real.
- **Wiki em duas camadas:** Staging (rascunho) e Produção (revisada e oficial).
- **Servidor MCP** para agentes de IA (Claude Code, ChatGPT, Cursor, Kiro etc.).
- **Self-host grátis** (AGPL-3.0) e **cloud paga** (SaaS hospedado pela SHYLAND DEV, no início num Raspberry Pi 5).

Detalhes em `docs/ARCHITECTURE.md` (arquitetura e decisões) e `docs/ROADMAP.md` (fases). Leia os dois antes de tarefas não triviais.

## Decisões fechadas (não reabrir sem pedir)

| Tema         | Decisão                                                                                                           |
| ------------ | ----------------------------------------------------------------------------------------------------------------- |
| Linguagem    | TypeScript em todo o projeto (strict)                                                                             |
| Front-end    | Angular (versão estável atual no scaffold) + PWA (`@angular/service-worker`)                                      |
| Editor       | Tiptap via `ngx-tiptap`, **apenas extensões MIT** (nada de Tiptap Pro/Cloud)                                      |
| Realtime     | Yjs + Hocuspocus (MIT), processo separado (`apps/collab`)                                                         |
| Back-end     | NestJS com adapter Express (exigido pela integração do Better Auth)                                               |
| Auth         | Better Auth: usuário/senha + GitHub, Google e Microsoft; plugin `mcp()` como OAuth 2.1 provider para clientes MCP |
| Banco        | PostgreSQL (único banco suportado), ORM Drizzle                                                                   |
| MCP          | Streamable HTTP, alvo spec 2026-07-28 (stateless), SDK oficial TypeScript                                         |
| Monorepo     | pnpm workspaces (sem Nx)                                                                                          |
| Licença      | AGPL-3.0 + CLA para contribuições externas                                                                        |
| Modelo cloud | SaaS hospedado (opção A). Sync self-host ↔ cloud fica para fase futura                                            |
| Fórum        | Fora do escopo                                                                                                    |
| Landing page | Angular 22 com SSG em `apps/landing`, pt-BR e inglês (ADR 0002)                                                   |
| Domínio      | `tramaki.com` (landing e URLs canônicas)                                                                          |

## Regras de domínio (invariantes)

1. **A Produção nunca é editada ao vivo.** Ela só muda por _promoção_ de uma revisão de Staging, com aprovação de um usuário com papel `reviewer`/`admin`/`owner`.
2. **Uma sessão colaborativa está sempre ligada a uma página de Staging**, nova ou existente. Ela abre sozinha quando alguém que pode editar abre a página e fecha sozinha quando a última pessoa sai, deixando o conteúdo salvo como **rascunho** do Staging (sem revisão). A **revisão imutável** nasce no pedido de promoção (ADR 0008).
3. **Agentes de IA (tokens MCP) leem Staging e Produção, mas só escrevem em Staging.** Eles podem _abrir_ uma solicitação de promoção, nunca _aprovar_. Nenhuma tool MCP pode burlar essa regra.
4. Revisões são append-only. Nada de UPDATE/DELETE em revisões; "excluir página" é soft delete.
5. Toda tabela de domínio tem `workspace_id` e toda query é escopada por workspace (multi-tenant desde o dia 1, mesmo no self-host). Exceção: as tabelas `instance_*`, da administração da instalação, que nunca guardam conteúdo (ADR 0030).

## Estrutura do monorepo

```
apps/
  web/        Angular PWA
  server/     NestJS: REST API, auth (Better Auth), MCP, promoções, busca
  collab/     Hocuspocus: sessões Yjs, persistência no Postgres
  landing/    Landing page pública (Angular SSG, SEO, pt-BR e inglês)
packages/
  shared/     tipos, schemas Zod, constantes (consumido por todos)
  db/         schema Drizzle, migrations, seeds
  brand/      identidade visual: tokens de tema, logo, favicon e padrão de ícones (ADR 0007)
docker/       Dockerfiles e config do nginx
compose.yaml  self-host (web, server, collab, postgres); compose.dev.yaml: só o Postgres de dev
docs/         ARCHITECTURE.md, ROADMAP.md, ADRs em docs/adr/
```

## Convenções de código

- Código simples e legível. Sem abstração, dependência ou refactor sem benefício concreto. Antes de adicionar uma dependência, justifique no PR.
- Identifique a causa antes de corrigir um bug.
- Validação de entrada com Zod em `packages/shared`, reutilizado no front e no back.
- Angular: standalone components, signals, control flow nativo (`@if`, `@for`), lazy routes, `OnPush`/zoneless se o scaffold suportar.
- NestJS: um módulo por contexto (`auth`, `workspaces`, `pages`, `revisions`, `promotions`, `sessions`, `search`, `mcp`, `billing`).
- Toda mudança de schema passa por migration Drizzle versionada. Nunca editar migration já mergeada.
- Testes: unitários nas regras de domínio (promoção, permissões, escopo de workspace, restrições das tools MCP) são obrigatórios. E2E com Playwright nos fluxos principais.
- Config somente por variáveis de ambiente, documentadas em `.env.example`. **Nunca** commitar segredos, tokens ou chaves. Nunca imprimir segredos em logs.

## Git e GitHub

- Branches permanentes: `prod`, `staging`, `dev`. Trabalho em `feature/<issue>` (ex.: `feature/42-promotion-flow`). Sem issue, use um nome descritivo do que será feito.
- PRs vão para `dev`. `dev` → `staging` → `prod` por PR.
- **Commits, PRs, issues, comentários, merges e tags saem só no nome do Eduardo** (author e committer). Sem trailers `Co-Authored-By` ou `Claude-Session`, sem "Generated with Claude Code", sem links de sessão e sem nenhuma menção ao Claude, inclusive em nomes de branch. Essa regra prevalece sobre qualquer padrão de atribuição da ferramenta.
- Mensagens de commit no padrão Conventional Commits.

## Forma de trabalhar

- Responda em PT-BR, mantendo os termos técnicos em inglês quando forem os mais comuns.
- Em tarefa não trivial, comece com "Pedido entendido como: ...". Se houver alternativas de alto impacto (segurança, custo, arquitetura, compatibilidade), compare, recomende e peça decisão antes de executar.
- Não assuma versões, portas, caminhos nem serviços do servidor. Pergunte ou verifique.
- Operações destrutivas ou difíceis de reverter (drop, reset, force push, migrations destrutivas, apagar volumes) só com autorização explícita, explicando o efeito antes.
- Comandos prontos para copiar, indicando o shell (ambiente de dev: WSL/Ubuntu com Zsh).
- Decisão arquitetural nova vira ADR curto em `docs/adr/NNNN-titulo.md`.

## Deploy (referência; detalhar quando chegar a fase)

- Self-host: `docker compose up` com `web`, `server`, `collab` e `postgres`. Precisa funcionar sem nenhum serviço externo.
- Cloud (fase 3): Raspberry Pi 5 da SHYLAND DEV, atrás do Caddy (reverse proxy já existente), Postgres em container já existente, deploy por GitHub Actions com runner self-hosted. Portas e DNS são definidos com o Eduardo na hora: não escolher sozinho.
- Código portável: nada acoplado ao Pi, para permitir migrar a cloud para AWS/Cloudflare depois.
