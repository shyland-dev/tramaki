# 0003 — Workspaces com o plugin `organization` do Better Auth

- **Status:** aceito
- **Data:** 12/12/2026

## Contexto

O Tramaki é multi-tenant desde o dia 1: toda tabela de domínio tem `workspace_id`. Um workspace tem membros com papéis (viewer, editor, reviewer, admin, owner) e convites. O Better Auth, já escolhido para auth, tem um plugin `organization` que cobre organizações, membros, convites e papéis customizados (`plugins/access`).

## Alternativas

- **A.** Plugin `organization`, com as tabelas renomeadas para `workspace`, `member` e `invitation`. Menos código próprio; convites, troca de workspace ativo e checagem de papel já vêm prontos.
- **B.** Tabelas e endpoints próprios. Controle total, mas reimplementa o que o plugin já faz (convites com expiração, sessão com workspace ativo, permissões).

## Decisão

Opção **A**. Os papéis do Tramaki são declarados com o controle de acesso do plugin. As tabelas de domínio referenciam `workspace.id` como `workspace_id`. A regra "agente nunca aprova promoção" continua no server, fora do plugin.

## Consequências

- O formato das tabelas de workspace segue o Better Auth; atualizações do plugin podem exigir migrations.
- O schema do Better Auth é gerado para o Drizzle e versionado em `packages/db` como qualquer outra migration.
