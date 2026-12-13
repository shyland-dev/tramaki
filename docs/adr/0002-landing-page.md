# 0002 — Landing page em `apps/landing` com Angular SSG

- **Status:** aceito
- **Data:** 12/12/2026

## Contexto

O Tramaki precisa de uma landing page pública, com SEO otimizado, para atrair clientes da cloud e usuários do self-host. O `apps/web` é uma PWA autenticada e renderizada no cliente, o que não serve para indexação. O dono pediu que a landing fique neste repositório.

## Alternativas

- **A.** `apps/landing` em Angular 22 com SSG (`outputMode: 'static'`). Mantém a stack e o `@shyland-dev/ui`, gera HTML estático no build e não precisa de servidor.
- **B.** Astro. Excelente para sites de conteúdo e quase sem JS, mas adiciona uma segunda stack de front-end e não usa o `@shyland-dev/ui`.
- **C.** Rotas públicas dentro do `apps/web`. Não acrescenta app, mas mistura PWA autenticada com páginas públicas e depende de renderização no cliente.

## Decisão

Opção **A**, com:

- idiomas pt-BR (`/`) e inglês (`/en`), com `hreflang`;
- domínio canônico `tramaki.com`, configurável por variável de ambiente no build;
- CTA "em breve" enquanto o repositório é privado;
- deploy na Fase 3, com hospedagem definida com o dono.

## Consequências

- Um app a mais no monorepo, com build próprio e imagem estática.
- O CI ganha uma verificação de Lighthouse para a landing.
- Mudanças de conteúdo exigem novo build e deploy (aceitável para uma landing).
