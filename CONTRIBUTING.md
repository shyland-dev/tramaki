# Contribuindo com o Tramaki

Obrigado pelo interesse! O projeto ainda está em fase inicial e **não aceita contribuições externas por enquanto**: o CLA ([CLA.md](CLA.md)) está em revisão jurídica. Este guia vale para o time e passa a valer para todos quando o CLA entrar em vigor.

## Antes de começar

- Leia o [CLAUDE.md](CLAUDE.md) (decisões fechadas, invariantes de domínio e convenções), o [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) e o [docs/ROADMAP.md](docs/ROADMAP.md).
- Decisões fechadas não são reabertas num PR. Proponha a mudança numa issue primeiro.
- Decisão arquitetural nova vira ADR curto em `docs/adr/NNNN-titulo.md`.

## Ambiente

Requisitos: Node 26 (`.nvmrc`), pnpm 12 e Docker com Compose.

```zsh
nvm use
npm install -g pnpm@12
pnpm install
cp .env.example .env
pnpm db:up      # Postgres de dev em 127.0.0.1:5433
pnpm dev        # web :4200, server :3000, collab :1234
```

## Fluxo de Git

- Branches permanentes: `prod`, `staging` e `dev`. Todo trabalho sai de `dev`.
- Uma issue por item. Branch `feature/<nº-da-issue>-<descricao-curta>` (ex.: `feature/42-promotion-flow`).
- Commits pequenos em [Conventional Commits](https://www.conventionalcommits.org/pt-br/) (`feat:`, `fix:`, `docs:`, `chore:`, `test:`, `ci:`, `build:`, `refactor:`, `style:`).
- PR para `dev`. Promoção `dev` → `staging` → `prod` também por PR.
- O CI precisa passar: lint, formatação, testes, build e as imagens Docker (amd64 e arm64).

### Rulesets das branches `prod`, `staging` e `dev`

| Ruleset                        | Origem      | Regra                                                                                                                                                  |
| ------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Protect branches               | organização | Mudança só por PR, com 1 aprovação                                                                                                                     |
| Protect branches from deletion | organização | Sem apagar a branch e sem force push                                                                                                                   |
| Tramaki CI checks              | repositório | Os 6 checks do CI passam antes do merge: `Lint, test e build`, `E2E (Playwright)`, `Lighthouse (landing)` e `Imagem server/collab/web (amd64 + arm64)` |
| Tramaki review protections     | repositório | Commit novo descarta as aprovações; arquivos do [CODEOWNERS](.github/CODEOWNERS) exigem a aprovação de code owner                                      |

Admins da organização podem passar por cima de todos (bypass), menos do que impede apagar a branch e fazer force push. Se mudar o nome de um job do CI, atualize o ruleset "Tramaki CI checks" no mesmo PR.

### PRs de forks

O deploy da staging usa um runner self-hosted, e um PR de fork pode trazer um workflow alterado que peça esse runner. Por isso:

- Workflows de PR de fork só rodam depois da aprovação de alguém com acesso de escrita. **Aprovar a execução já é o ponto de risco**, mesmo sem merge.
- Antes de aprovar, leia o diff inteiro, com atenção a `.github/`, `infra/`, Dockerfiles, `package.json` e lockfile. Repita a leitura a cada commit novo.
- Na dúvida, não aprove a execução.
- O runner self-hosted só roda em `push` e `workflow_dispatch`, nunca em `pull_request`.
- Nunca use `pull_request_target` com checkout do código do PR.

## Antes de abrir o PR

```zsh
pnpm lint
pnpm format:check
pnpm test
pnpm build
pnpm test:e2e   # se mexeu em fluxo de tela; ver "Testes E2E" no README
```

Na descrição do PR, explique o que muda, justifique qualquer dependência nova e diga como validar.

## Código

- TypeScript strict. Código simples e legível, sem abstração sem benefício concreto.
- Identifique a causa antes de corrigir um bug.
- Validação de entrada com Zod em `packages/shared`.
- Toda mudança de schema passa por migration Drizzle versionada. Nunca edite uma migration já mergeada.
- Regras de domínio (promoção, permissões, escopo de workspace, restrições das tools MCP) exigem testes unitários.
- Config só por variáveis de ambiente, documentadas no `.env.example`. **Nunca** commite segredos.

## Segurança

Encontrou uma vulnerabilidade? Não abra issue pública: escreva para a SHYLAND DEV pelos canais do perfil [shyland-dev](https://github.com/shyland-dev).

## Licença

Ao contribuir, você concorda com o [CLA](CLA.md). O projeto é distribuído sob a [AGPL-3.0](LICENSE).
