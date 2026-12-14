# 0016 — Bundle inicial sem a lib de UI (lazy loading)

- **Status:** aceito
- **Data:** 14/12/2026

## Contexto

O bundle inicial do web chegou a 599.95 kB, com o aviso do budget em 600 kB. As rotas já eram lazy, mas o `main` tinha cerca de 275 kB do `@shyland-dev/ui` e do `@angular/forms`. A lib é publicada como um módulo único (fesm), e o esbuild divide o código por módulo: como o `main` importava a lib (`provideShyIcons` no `app.config`, `SnackbarService` no `PwaStatus` e no arquivo da captura do pedido de instalação da PWA), todas as partes da lib usadas em qualquer tela iam para o bundle inicial.

As alternativas eram subir o budget ou dividir o bundle. O Eduardo escolheu dividir com lazy loading (14/12/2026).

## Decisão

- O `main` não importa o `@shyland-dev/ui` (nem nada que o importe). `app.routes.ts` tem uma única rota, que carrega `app.lazy-routes.ts` com todas as telas, os guards e a auth.
- A rota-pai lazy fornece o `IconRegistry` e `provideShyIcons(...APP_ICONS)` (lista em `app.icons.ts`). O `IconRegistry` da lib é `providedIn: 'root'` e lê os ícones só do injector onde é criado; por isso ele é fornecido de novo na rota, junto com os ícones. Overlays abertos por template (menus, diálogos) herdam esse injector.
- O `PwaStatus` (versão nova, sem conexão) é carregado por `import()` logo depois do bootstrap.
- A captura do `beforeinstallprompt` fica em `pwa/install-prompt.ts`, sem a lib.
- Budget do bundle inicial: aviso em 400 kB (erro continua em 1 MB).

## Consequências

- Bundle inicial de 599.95 kB para 312.79 kB (transferência estimada de 140 kB para 80 kB). A lib chega num chunk lazy junto com a primeira tela.
- Novo código eager (`main.ts`, `app.ts`, `app.config.ts`, `app.routes.ts`) não pode importar o `@shyland-dev/ui`. O budget de 400 kB avisa se isso acontecer.
- Um componente criado pelo `OverlayService` sem injector próprio usa o `IconRegistry` da raiz, que só tem os ícones internos da lib. Um ícone do app nesse caso faria o catálogo completo (2.4 MB) ser baixado. Hoje nenhum caso assim existe (conferido no navegador: zero downloads do catálogo).
