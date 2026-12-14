# 0018 — Telas ao vivo com Server-Sent Events

- **Status:** aceito
- **Data:** 14/12/2026

## Contexto

Fora do editor (que é ao vivo pelo Hocuspocus), as telas só mostravam mudanças de outras pessoas ao recarregar: página ou space criado, renomeado ou excluído, membro convidado, pedido aprovado. O ARCHITECTURE dizia que a sincronização da wiki é por pull, "sem WebSocket". O pedido #162 é atualizar essas telas sozinhas. As opções eram polling, WebSocket no server ou Server-Sent Events. O Eduardo escolheu SSE do server (14/12/2026).

## Decisão

- `GET /api/workspaces/:id/events` no server (NestJS), `text/event-stream`, só para membros (`staging:read`; quem não é membro recebe 404, como no resto da API).
- O aviso nasce no `recordAudit`: todo evento de auditoria (REST, MCP e hooks do Better Auth) publica `event: change` com a categoria do evento (`auditCategory`: `pages`, `members`, `promotions`, `revisions`, `workspace`). O aviso não leva conteúdo; a tela busca pela API, com as permissões de sempre.
- O aviso sai 300 ms depois do evento: a auditoria pode estar dentro de uma transação ainda aberta, e avisos iguais nesse intervalo viram um só.
- Os avisos ficam num `EventEmitter` na memória do processo do server. Comentário de keep-alive a cada 25 s (o nginx corta em 60 s sem tráfego) e `X-Accel-Buffering: no` para o nginx não segurar a resposta.
- No web, o `CurrentWorkspace` abre um `EventSource` por workspace aberto (reconexão automática do navegador) e expõe um contador por categoria; as telas leem o contador no effect que carrega os dados.

## Consequências

- Unidirecional e leve, sem lib nova nem protocolo novo nos proxies. A edição ao vivo continua só no Hocuspocus.
- Com mais de uma instância do server, cada uma só avisa os próprios clientes. Para escalar horizontalmente, trocar o `EventEmitter` por `LISTEN/NOTIFY` do Postgres, sem mudar o protocolo.
- Um membro removido segue conectado até a conexão cair, mas só recebe nomes de categorias; os dados continuam protegidos na API.
- Uma conexão HTTP aberta por aba com workspace aberto. No HTTP/2 (Caddy na cloud) isso não consome o limite de conexões do navegador.
