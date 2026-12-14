# 0013 — Endpoint MCP e escrita de agentes no Staging

- **Status:** aceito
- **Data:** 13/12/2026

## Contexto

Com o OAuth pronto (ADR 0012), falta o endpoint que os agentes usam (issue #94): quais tools existem, em que formato o agente lê e escreve, como fica a regra 3 e o que acontece quando o agente quer editar uma página que está numa sessão ao vivo.

## Decisão

- **Transporte:** `@modelcontextprotocol/server` 2.5.0, `createMcpHandler` em `POST /mcp` (fora do prefixo `/api`), stateless, atrás do `requireMcpAuth` do Better Auth (assinatura, emissor, audiência `/mcp`). O alvo é a spec 2026-07-28; clientes da geração 2025 continuam atendidos pelo fallback stateless do próprio SDK (sem sessão de protocolo), porque vários agentes ainda não migraram. Origem de browser diferente da `PUBLIC_URL` recebe 403.
- **Tools por scope** (só entram as do scope concedido; cada uma confere o papel da pessoa no workspace pelo `WorkspaceAccess`):
  - `wiki:read`: `list_workspaces`, `get_workspace_map` (o `index.md` do Mapa), `read_page` (`staging` ou `production`) e `list_revisions`.
  - `wiki:draft`: `create_page` e `update_page`.
  - `promotion:request`: `request_publication`.
  - A busca (`search_pages`, em `wiki:read`) entrou com a issue #95 (ADR 0014).
- **Formato:** o agente lê e escreve Markdown. A escrita passa pelo `fromMarkdown` (`@tiptap/markdown`, MIT) e vira o documento do editor; `[[Título]]` vira link para a página com esse título no workspace. HTML não é interpretado.
- **Escrita:** cada escrita é uma revisão `origin=mcp`, com a pessoa como autora e o ator `agent` ("App (por Pessoa)") na auditoria. `update_page` exige o `version` lido no `read_page` (rascunho ou revisão atual); se o Staging mudou, a edição é recusada e o agente lê de novo.
- **Sessão ao vivo aberta: o agente só lê.** A edição é recusada com uma mensagem clara ("pessoas estão editando agora; tente mais tarde"). Entrar na sessão Yjs como mais um participante fica para depois: exige o agente conectado ao collab, cursor e conflitos em tempo real, sem pedido concreto hoje.
- **Regra 3:** não existe tool para aprovar, recusar ou editar a Produção. `request_publication` abre o pedido como `agent`; aprovar continua sendo de uma pessoa. Um teste unitário fixa a lista de tools.

## Consequências

- Uma escrita do agente é uma revisão nova (append-only); a próxima sessão ao vivo parte dela, por ser mais nova que o rascunho anterior (ADR 0008).
- Rate limit por token fica com a exposição pública (issue #97).
- Resources MCP (`tramaki://...`) ficam para depois: as tools já cobrem a leitura e são o que os agentes mais usam.
