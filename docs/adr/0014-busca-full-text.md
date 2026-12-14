# 0014 — Busca full-text no Postgres

- **Status:** aceito
- **Data:** 13/12/2026

## Contexto

A issue #95 pede busca nas páginas do workspace (Staging e Produção), para pessoas e para agentes (`search_pages` no MCP). O texto previa `unaccent` e coluna `tsvector` com índice GIN. Só que o conteúdo do Staging é "o rascunho da sessão se for mais novo que a revisão atual, senão a revisão" (ADR 0008): ele vive em duas tabelas e muda a cada fechamento de sessão. E `CREATE EXTENSION unaccent` exige permissão que o Postgres já existente no Pi pode não dar ao usuário do Tramaki.

## Decisão

- **Busca em tempo de consulta, por workspace:** `to_tsvector('portuguese', ...)` calculado na query sobre o conteúdo atual (CTE com a revisão atual + rascunho mais novo no Staging; `production_head` na Produção). Sem coluna gerada e sem índice por enquanto.
- **Acentos sem extensão:** `translate(lower(texto), 'áàâ…', 'aaa…')` nos dois lados (documento e termos), em vez de `unaccent`. O mesmo dobramento existe em `foldText` (`packages/shared`) para o trecho e o destaque no front.
- **Consulta:** até 8 termos, cada um com prefixo (`termo:*`), unidos com `&`. Título com peso A e conteúdo com peso B, ordenação por `ts_rank`. Páginas excluídas (soft delete) não aparecem.
- **Dicionário fixo `portuguese`** no MVP; idioma por workspace fica para quando houver pedido.
- **Acesso:** `GET /api/workspaces/:id/search?q&stage` exige `staging:read` ou `production:read` conforme a camada; a tool MCP usa a mesma checagem.

## Consequências

- Funciona em qualquer Postgres sem extensão nem migration.
- O custo cresce com o tamanho do workspace (varredura por consulta). Para wikis pequenas e médias é suficiente; se ficar lento, o próximo passo é uma tabela de índice (`search_document`) atualizada no fechamento da sessão e na promoção, com GIN — sem mudar a API.
- Busca semântica (pgvector) continua como fase futura.
