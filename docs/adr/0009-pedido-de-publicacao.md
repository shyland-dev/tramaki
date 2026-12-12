# 0009 — Pedido de publicação (Staging → Produção)

- **Status:** aceito
- **Data:** 12/12/2026

## Contexto

Com o ADR 0008, o Staging é um rascunho vivo: a sessão salva sozinha e não gera revisão. O Eduardo pediu que a revisão nasça quando alguém quiser mandar a página para a Produção, "como um pull request", e que um usuário com papel `reviewer` leia, valide e aprove antes de a Produção mudar (regra 1). Agentes de IA podem pedir, nunca aprovar (regra 3).

## Decisão

- **Pedir** (`POST .../pages/:pageId/promotions`, `promotion:request`):
  - se o rascunho é mais novo que a última revisão e o texto mudou, ele vira uma revisão imutável (`origin=session`, autor = quem pediu);
  - o pedido aponta para essa revisão e guarda o que estava na Produção naquele momento (`base_revision_id`);
  - um pedido aberto por página (índice único parcial). Pedir de novo com texto novo cancela o anterior ("substituído"); pedir de novo sem mudança devolve o mesmo pedido;
  - nada para publicar (página vazia, ou a Produção já está nesta revisão): `409 nothing_to_promote`.
- **Decidir** (`POST .../promotions/:id/approve | reject`, `promotion:approve`): só pessoas. O service recusa ator que não seja `user`, mesmo que algum controller futuro (MCP) o chame. A aprovação trava a página, confere se o pedido ainda está aberto (`409 promotion_closed`) e se a revisão é mais nova que a publicada (`409 promotion_outdated`), e grava o ProductionHead, o pedido e a auditoria na mesma transação.
- **Cancelar** (`POST .../promotions/:id/cancel`): quem pediu, ou um revisor.
- **ProductionHead** fica na tabela `production_head` (uma linha por página), sem coluna nova em `page`. Assim a referência circular `page` ↔ `revision` não existe.
- **Quem pediu pode aprovar o próprio pedido** se tiver `promotion:approve`. Num workspace pequeno (só o dono), proibir isso travaria a publicação. A auditoria registra quem pediu e quem aprovou.
- **Telas:** botão "Enviar para produção" na página (com mensagem opcional), aba "Publicações" com a fila e o detalhe do pedido (diff contra a Produção, comentário, aprovar, recusar, cancelar). A página mostra "Na Produção: revisão #N" ou o pedido aguardando.
- **Auditoria:** `promotion.requested`, `promotion.approved`, `promotion.rejected` e `promotion.cancelled`, com o diff no feed (filtro "Publicações").

## Alternativas descartadas

- **Aprovação por mais de um revisor:** útil em equipes grandes, mas complica o MVP. Pode virar configuração do workspace depois.
- **Proibir aprovar o próprio pedido:** trava workspaces com uma pessoa só. Fica como opção futura.
- **Coluna `production_revision_id` em `page`:** cria FKs cruzadas entre `page` e `revision` no schema Drizzle (import circular).

## Consequências

- A leitura da Produção (#25) parte de `production_head`.
- As tools MCP (Fase 2) usam o mesmo `PromotionsService.request` com ator `agent`. Aprovar por MCP é recusado no próprio service.
