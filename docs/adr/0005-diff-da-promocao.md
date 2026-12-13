# 0005 — Diff da promoção por linhas do Markdown

- **Status:** aceito
- **Data:** 12/12/2026

## Contexto

A tela de promoção Staging → Produção mostra o que muda entre a revisão de Produção e a revisão candidata. Cada revisão guarda `content_json` (canônico) e `content_md` (gerado).

## Alternativas

- **A.** Diff linha a linha do `content_md` com a lib `diff` (jsdiff, BSD-3-Clause). Simples, legível para revisores e igual ao que os agentes leem.
- **B.** Diff estrutural do documento ProseMirror. Mais rico (formatação, nós), porém bem mais complexo para o MVP.

## Decisão

Opção **A** no MVP. O diff estrutural pode vir depois, se os revisores pedirem.

## Consequências

- Mudanças só de formatação aparecem como linhas alteradas no Markdown.
- Uma dependência nova (`diff`), sem dependências próprias.
