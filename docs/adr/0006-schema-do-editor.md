# 0006 — Schema do editor em `packages/shared`

- **Status:** aceito
- **Data:** 12/12/2026

## Contexto

O mesmo conjunto de extensões Tiptap define o schema do documento no web (editor), no server (ProseMirror JSON → Markdown) e no collab (Yjs → ProseMirror JSON ao finalizar a sessão). Se os três divergirem, conteúdo se perde na conversão.

## Alternativas

- **A.** Lista de extensões em `packages/shared/src/editor`, exportada como subcaminho `@tramaki/shared/editor`.
- **B.** Um pacote novo `packages/editor`.

## Decisão

Opção **A**. O subcaminho separado evita que quem importa só tipos e schemas Zod carregue o Tiptap.

## Consequências

- `packages/shared` passa a depender de `@tiptap/*` (só extensões MIT).
- Qualquer extensão nova entra nesse arquivo e vale para os três apps.
