# 0007 — Identidade visual "Fio de Jade" em `packages/brand`

- **Status:** aceito
- **Data:** 12/12/2026

## Contexto

O web e a landing usavam o visual padrão da `@shyland-dev/ui` (violeta), igual ao de qualquer produto da SHYLAND DEV. O Tramaki precisa de identidade própria (paleta, logo, favicon e layouts) que funcione no celular, no tablet, no notebook e no desktop.

## Alternativas

Três direções foram comparadas numa prévia visual:

- **A. Índigo Trama:** violeta da SHYLAND com coral.
- **B. Fio de Jade:** verde-azulado (jade) com âmbar.
- **C. Tinta Noturna:** azul tinta com magenta.

Para onde colocar a identidade:

- tokens e assets copiados em cada app;
- um pacote `packages/brand` usado pelo web e pela landing.

## Decisão

Direção **B**, escolhida pelo Eduardo, num pacote `@tramaki/brand` sem build.

O pacote tem dois arquivos principais:

- `theme.css`: carregado depois da lib. Sobrescreve as escalas primitivas `--shy-primary-*` e `--shy-neutral-*` e adiciona os tokens `--tramaki-*` (âmbar de destaque, gradientes, padrão) e as classes `.tramaki-hero` e `.tramaki-thread`.
- `assets/`: logo (um "T" de três fios entrelaçados), favicon e `pattern.svg`. O `pattern.svg` é gerado por `scripts/build-pattern.mjs` a partir dos ícones da lib (Bootstrap Icons, MIT).

## Consequências

- Os componentes da lib seguem iguais: só mudam as cores, porque usam os tokens semânticos.
- Contraste AA conferido: branco sobre primary-600 dá 4,76:1 e primary-400 sobre o fundo escuro, 9,25:1. No tema claro, o texto em gradiente usa `--tramaki-gradient-ink`, mais escuro.
- Os assets são servidos em `/brand/*` (glob de assets no `angular.json` dos dois apps).
- Os ícones do PWA (#26) e qualquer tela nova partem desses tokens e assets.
