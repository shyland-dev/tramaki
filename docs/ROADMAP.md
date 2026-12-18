# Roadmap — Tramaki

Cada fase termina com tudo funcionando via `docker compose up`. Uma issue por item. Branch `feature/<issue>`.

## Fase 0 — Fundação

- [x] Monorepo pnpm (`apps/web`, `apps/server`, `apps/collab`, `packages/shared`, `packages/db`)
- [x] TypeScript strict, ESLint, Prettier e scripts raiz (`dev`, `build`, `test`, `lint`)
- [x] Docker Compose de dev (Postgres) e Dockerfiles multi-arch
- [x] CI no GitHub Actions: lint, test e build em PR para `dev`
- [x] LICENSE (AGPL-3.0), CLA, README, CONTRIBUTING, `.env.example`
- [x] Branches `prod`/`staging`/`dev` com rulesets
- [x] Landing page com SEO (`apps/landing`): Angular SSG, pt-BR e inglês, `tramaki.com` (ADR 0002)

## Fase 1 — MVP

- [x] Auth: Better Auth (email/senha, GitHub, Google, Microsoft), telas de login e cadastro
- [x] Workspaces, membros, convites e papéis
- [x] Spaces e páginas (árvore, slug, soft delete)
- [x] Editor Tiptap em Staging, com tabelas, links entre páginas e auditoria com diff
- [x] Sessões colaborativas: collab Hocuspocus, presença/cursores, abrem e fecham sozinhas e salvam o rascunho (ADR 0008)
- [x] Promoção Staging → Produção com diff e aprovação (ADR 0009)
- [x] Leitura da Produção (com ETag) e histórico de revisões
- [x] Índice global do workspace (mapa para pessoas e agentes)
- [x] PWA: instalável, app shell offline
- [x] Testes de domínio (promoção, permissões, escopo de workspace) e E2E dos fluxos principais
- [x] Staging no Raspberry Pi: deploy contínuo pelo runner self-hosted, email pela Cloudflare (ADR 0010), landing pública e app só na LAN/VPN
- [x] Self-host com domínio próprio: imagens versionadas no GHCR, Caddy opcional e guia (ADR 0011)

## Fase 2 — IA e busca

- [x] Busca full-text
- [x] Plugin `mcp()` do Better Auth (OAuth 2.1 + CIMD) e endpoint `/mcp`
- [x] Tools MCP, escopos e auditoria (resources `tramaki://` ficam para depois)
- [x] Guia de conexão: Claude Code, ChatGPT, Cursor, Kiro (aba Agentes e `docs/mcp.md`)
- [x] Produção offline na PWA (IndexedDB, ADR 0021)

## Fase 3 — Cloud (SaaS) no Raspberry Pi

- [ ] `DEPLOY_MODE=cloud`: onboarding, limites por plano
- [ ] Deploy da landing em `tramaki.com` (hospedagem definida com o Eduardo)
- [ ] Deploy no Pi: Caddy, Postgres existente, runner self-hosted (portas e DNS definidos com o Eduardo)
- [ ] Backups, monitoramento e rate limit
- [ ] Billing (gateway: Stripe, ADR 0023)
- [x] Importar `.md` (um ou vários arquivos, com `[[links]]`) e exportar página como `.md` e PDF (#128)
- [x] Import do Notion (export "Markdown & CSV", ADR 0022)

## Fase 4 — Escala e sync

- [ ] Sync self-host ↔ cloud (relay pago)
- [x] Edição offline de Staging (Yjs no IndexedDB do app, ADR 0024)
- [x] Permissões por space (space restrito, ADR 0025)
- [x] SSO (OIDC/SAML por workspace, ADR 0026): livre no self-host; na cloud, pago quando houver billing
- [x] Busca semântica (modelo local ONNX + pgvector, ADR 0027)
- [x] Notificações no app: convites, publicação e menções com `@` (ADR 0028)
- [x] Autoria do texto: quem editou cada palavra por último, no rascunho e na Produção (ADR 0029)
- [x] Administração da instalação: contas, sessões e workspaces em `/admin` (ADR 0030)
- [x] Permissões por papel ajustáveis em cada workspace (ADR 0031)
- [x] Publicar no Git ao aprovar: GitHub, GitLab e Bitbucket, commit direto ou PR (ADR 0032)
- [x] Imagens e anexos nas páginas (ADR 0033)
- [x] Lixeira, e restaurar uma revisão antiga no rascunho (ADR 0034)
- [x] Backup automático no self-host, com a restauração testada (ADR 0035)
- [x] Comentários presos a um trecho, com respostas, menções e resolver (ADR 0036)
- [x] Avisos no aparelho com o app fechado, por Web Push (ADR 0037)
- [x] Modelos de página (do app e do workspace) e listas de tarefas com responsável (ADR 0038)
- [x] Responsável e prazo de revisão por página, com aviso quando vence (ADR 0039)
- [x] Favoritas, recentes e seguir páginas publicadas (ADR 0040)
- [x] Links públicos de páginas publicadas, permitidos pelo admin e revogáveis (ADR 0041)
- [x] Avisos externos ao publicar: Slack, Discord, Teams ou URL própria assinada (ADR 0042)
- [x] Diagramas Mermaid nos blocos de código, desenhados no navegador (ADR 0043)
- [x] White-label: nome, logo, ícone e paleta de cores (temas claro e escuro) da instalação pelo /admin (ADR 0044)
- [ ] Migração da cloud para AWS/Cloudflare
