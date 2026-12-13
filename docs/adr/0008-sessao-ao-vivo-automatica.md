# 0008 — Sessão ao vivo automática e rascunho sem revisão

- **Status:** aceito
- **Data:** 12/12/2026

## Contexto

Na primeira versão das sessões (#23), alguém clicava em "Editar ao vivo", os outros entravam e alguém clicava em "Finalizar", que gerava uma revisão imutável. O Eduardo pediu outro comportamento:

- a sessão abre sozinha quando alguém que pode editar abre a página, e quem chega depois entra nela;
- ela continua aberta enquanto houver pelo menos uma pessoa conectada, mesmo que quem abriu saia;
- quando a última pessoa sai, a sessão fecha sozinha para economizar recursos e o conteúdo fica salvo no Staging;
- fechar a sessão **não** gera revisão. A revisão nasce quando alguém pede para mandar a página para a Produção (pedido de promoção, como um pull request), e um `reviewer`/`admin`/`owner` lê, valida e aprova.

Isso muda a invariante 2 do `CLAUDE.md` ("Finalizar a sessão gera uma revisão imutável").

## Decisão

- **Rascunho do Staging** = o conteúdo da sessão mais recente da página. A tabela `collab_session` guarda, além do Yjs, `content_json`, `content_md`, `start_md` (o Markdown no início, para o diff) e `editor_ids` (quem editou). `GET .../staging` devolve `{ page, revision, draft }`.
- **Abrir:** a tela da página chama `POST .../session` para quem tem `staging:write`. A sessão nova continua do Yjs da sessão anterior, se ele for mais novo que a revisão mais recente; senão, parte da revisão.
- **Fechar:** o collab conta as conexões do documento. Quando a contagem chega a zero, ele agenda o fechamento para `COLLAB_CLOSE_DELAY_SECONDS` (padrão 30 s; quem reconecta antes cancela) e chama `POST /api/internal/collab/sessions/:id/close`. A rota exige o header `x-tramaki-collab-secret` com o `COLLAB_SECRET` (mínimo 32 caracteres), que é comparado com `timingSafeEqual`. Ao subir, o collab agenda o fechamento de toda sessão que ficou aberta. Uma falha no fechamento é tentada de novo até 5 vezes.
- **Auditoria:** fechar grava `session.finalized` (ator de sistema "Sessão ao vivo") com quem editou e as linhas adicionadas e removidas. O diff fica em `GET .../sessions/:id/diff` e aparece no feed de atividade.
- **Revisões:** só pelo pedido de promoção (#24), por salvamento manual sem sessão aberta (que a tela não usa mais) e pelos agentes MCP. Elas continuam append-only.

## Alternativas descartadas

- **Revisão a cada fechamento:** enche o histórico de revisões sem valor e não era o pedido.
- **Fechar só pelo navegador (`beforeunload`):** não funciona quando o app é fechado à força ou cai a rede. O collab é quem sabe quem está conectado.
- **Fechar no `onDisconnect` sem atraso:** um recarregamento da página fecharia e reabriria a sessão.

## Consequências

- O Staging sempre mostra o que foi escrito por último, sem passo manual.
- A promoção precisa congelar o rascunho numa revisão imutável antes da revisão pelo reviewer (#24).
- Server e collab precisam do mesmo `COLLAB_SECRET`.
