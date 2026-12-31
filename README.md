# Tramaki

Wiki colaborativa open source da SHYLAND DEV: edição em tempo real, Staging e Produção e integração com agentes de IA via MCP.

> **Status:** pré-lançamento. As versões `0.1.0-rc.N` já podem ser instaladas e testadas no [self-host](#self-host); a primeira versão estável será a `v0.1.0`. Veja as [releases](https://github.com/shyland-dev/tramaki/releases) e o [roadmap](docs/ROADMAP.md).

## O que é

- **Sessões colaborativas:** várias pessoas editam a mesma página ao vivo.
- **Duas camadas:** Staging (rascunho) e Produção (revisada e oficial). A Produção só muda por promoção aprovada.
- **Agentes de IA:** servidor MCP para Claude Code, ChatGPT, Cursor, Kiro e outros. Agentes leem tudo, mas só escrevem em Staging.
- **Self-host grátis** (AGPL-3.0) e, no futuro, **cloud paga** hospedada pela SHYLAND DEV.

## Stack

| Parte    | Tecnologia                                |
| -------- | ----------------------------------------- |
| Front    | Angular 22 (PWA), Tiptap via `ngx-tiptap` |
| Back     | NestJS 12 (Express), Better Auth          |
| Realtime | Yjs + Hocuspocus 4                        |
| Banco    | PostgreSQL 19 + Drizzle ORM               |
| Monorepo | pnpm workspaces, TypeScript 6 strict      |

## Estrutura

```
apps/
  web/        Angular PWA
  server/     NestJS: API, auth, MCP
  collab/     Hocuspocus: sessões Yjs
  landing/    landing page pública (Angular SSG, pt-BR e inglês)
packages/
  shared/     tipos, schemas Zod, constantes
  db/         schema Drizzle, migrations
  brand/      identidade visual: temas, logo e ícones
e2e/          testes E2E (Playwright) e de acessibilidade (axe)
docker/       Dockerfiles, nginx, Caddy e backup do self-host
infra/        staging no Raspberry Pi (não é usado pelo self-host)
scripts/      instalação do self-host
docs/         arquitetura, roadmap e ADRs
```

## Desenvolvimento

Requisitos: Node 26 (`.nvmrc`), pnpm 12 e Docker com Compose.

```zsh
pnpm install
cp .env.example .env
# Defina BETTER_AUTH_SECRET e COLLAB_SECRET no .env (openssl rand -hex 32 para cada um)
pnpm db:up      # Postgres de dev em 127.0.0.1:5433
pnpm dev        # web, server, collab e landing em modo watch
```

| Serviço | URL                              |
| ------- | -------------------------------- |
| web     | http://localhost:4200            |
| server  | http://localhost:3000/api/health |
| collab  | ws://localhost:1234              |
| landing | http://localhost:4300            |

No dev, o `ng serve` repassa `/api` para o server (`apps/web/proxy.conf.mjs`); no self-host, o nginx do web faz o mesmo. Assim web e API ficam no mesmo domínio e o cookie de sessão funciona.

Scripts da raiz:

| Script                   | O que faz                                                                                                        |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`               | Carrega o `.env` e sobe os apps em modo watch                                                                    |
| `pnpm build`             | Build de todos os pacotes                                                                                        |
| `pnpm test`              | Testes (Vitest). Os de integração rodam com `DATABASE_URL` definida (ex.: `set -a; . ./.env; set +a; pnpm test`) |
| `pnpm test:e2e`          | E2E (Playwright) dos fluxos principais e acessibilidade (axe). Precisa de `pnpm build` antes; ver abaixo         |
| `pnpm lint`              | ESLint                                                                                                           |
| `pnpm format`            | Prettier (`format:check` só verifica)                                                                            |
| `pnpm db:up` / `db:down` | Sobe ou derruba o Postgres de dev                                                                                |

### Testes E2E

Ficam em `e2e/` (Playwright). O próprio Playwright sobe o server e o collab a partir do `dist` e o web pelo `ng serve`, em portas separadas das do dev (`E2E_WEB_PORT`, `E2E_SERVER_PORT` e `E2E_COLLAB_PORT`; padrão 4400, 3400 e 1400) e com segredos gerados na hora. O banco vem de `DATABASE_URL`.

```zsh
pnpm build:packages && pnpm --filter @tramaki/server --filter @tramaki/collab build
pnpm --filter @tramaki/e2e exec playwright install chromium   # só na primeira vez
set -a; . ./.env; set +a; pnpm test:e2e
```

Os testes cobrem cadastro, criação de workspace, space e página, edição ao vivo (o rascunho persiste), sessão a dois, pedido de publicação, aprovação por um revisor, leitura da Produção e do histórico, e o axe nas telas principais no desktop e no celular com toque.

### Landing page

O build gera HTML estático já renderizado (SSG) em `apps/landing/dist/landing/browser`, com `sitemap.xml` e `robots.txt`. A URL pública vem de `SITE_URL` (padrão `https://tramaki.com`).

```zsh
pnpm --filter @tramaki/landing build
pnpm --filter @tramaki/landing lighthouse   # precisa de Chrome; exige nota mínima de 95
```

## Self-host

Sem domínio e sem email, com Cloudflare Tunnel, em um comando:

```sh
bash scripts/self-host-tunnel.sh
```

Guia completo, com domínio próprio, HTTPS, backup e atualização: [docs/self-host.md](docs/self-host.md) ([English](docs/self-host.en.md)).

```zsh
cp .env.example .env
# Defina no .env: TRAMAKI_VERSION, PUBLIC_URL (https://wiki.empresa.com), POSTGRES_PASSWORD (openssl rand -hex 24),
# BETTER_AUTH_SECRET e COLLAB_SECRET (openssl rand -hex 32 cada)
docker compose up -d                                          # atrás do seu proxy reverso
docker compose -f compose.yaml -f compose.caddy.yaml up -d    # ou com HTTPS automático (TRAMAKI_DOMAIN no .env)
```

As imagens (`linux/amd64` e `linux/arm64`) vêm do GHCR, publicadas a cada release (ADR 0011). Até a `v0.1.0` sair, a tag `latest` não existe: use em `TRAMAKI_VERSION` a versão de uma pré-release, sem o `v` (ex.: `0.1.0-rc.19`). Para compilar do código: `docker compose -f compose.yaml -f compose.build.yaml up -d --build`.

## Documentação

- [Arquitetura](docs/ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)
- [Decisões (ADRs)](docs/adr/)
- [Como contribuir](CONTRIBUTING.md)

## Licença

[AGPL-3.0](LICENSE). Quem oferecer o Tramaki modificado como serviço precisa publicar o código. Contribuições externas exigem o [CLA](CLA.md).

© 2026 SHYLAND DEV LTDA
