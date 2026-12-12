# 0001 — `@shyland-dev/ui` com Angular 22

- **Status:** aceito
- **Data:** 12/12/2026

## Contexto

O front-end usa o Angular estável atual (22.3.x, conforme o `CLAUDE.md`) e precisa usar o Design System da SHYLAND DEV, o `@shyland-dev/ui`. A versão publicada (1.3.1) declara peer `@angular/* ^21.2.0`, que não aceita o Angular 22.

## Alternativas

- **A.** Publicar `@shyland-dev/ui` 1.4.0 (repo `shyland-dev/npm`) com peer `>=21.2 <23`, depois de testar com Angular 22.
- **B.** Fixar o Angular 21 no Tramaki. Reabre a decisão de usar a versão estável atual.
- **C.** Angular 22 forçando a lib com `pnpm.peerDependencyRules.allowedVersions`. Funciona se a lib for compatível, mas esconde incompatibilidades.

## Decisão

Opção **A**. A atualização da lib é feita no repo `shyland-dev/npm`, em issue e PR próprios, depois da Fase 0 e antes das telas da Fase 1. Na Fase 0, o `apps/web` é só scaffold e não depende da lib.

## Consequências

- O `apps/web` só adiciona o `@shyland-dev/ui` quando a 1.4.0 estiver publicada.
- Até lá, nenhuma tela com estilo próprio entra no Tramaki.
