# 0018 — Telas ao vivo com Server-Sent Events

- **Status:** aceito
- **Data:** 14/12/2026 (consulta longa como reserva: 16/12/2026)

## Contexto

Fora do editor (que é ao vivo pelo Hocuspocus), as telas só mostravam mudanças de outras pessoas ao recarregar: página ou space criado, renomeado ou excluído, membro convidado, pedido aprovado. O ARCHITECTURE dizia que a sincronização da wiki é por pull, "sem WebSocket". O pedido #162 é atualizar essas telas sozinhas. As opções eram polling, WebSocket no server ou Server-Sent Events. O Eduardo escolheu SSE do server (14/12/2026).

## Decisão

- `GET /api/workspaces/:id/events` no server (NestJS), `text/event-stream`, só para membros (`staging:read`; quem não é membro recebe 404, como no resto da API).
- O aviso nasce no `recordAudit`: todo evento de auditoria (REST, MCP e hooks do Better Auth) publica `event: change` com a categoria do evento (`auditCategory`: `pages`, `members`, `promotions`, `revisions`, `workspace`). O aviso não leva conteúdo; a tela busca pela API, com as permissões de sempre.
- O aviso sai 300 ms depois do evento: a auditoria pode estar dentro de uma transação ainda aberta, e avisos iguais nesse intervalo viram um só.
- Os avisos ficam num `EventEmitter` na memória do processo do server (`LiveChannel`). O server manda `event: ready` ao abrir e `event: ping` a cada 25 s (o nginx corta em 60 s sem tráfego) e `X-Accel-Buffering: no` para o nginx não segurar a resposta.
- No web, o `CurrentWorkspace` abre um `EventSource` por workspace aberto (`openLiveChannel`) e expõe um contador por categoria; as telas leem o contador no effect que carrega os dados.

### Reserva: consulta longa (16/12/2026)

O quick tunnel da Cloudflare, usado no self-host sem domínio, [não suporta SSE](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/): os avisos não chegavam e as telas só mudavam ao recarregar. O SSE continua sendo o padrão, com uma reserva automática:

- Se o `ready` não chega em 5 s, o web passa para consulta longa (long polling) em `<canal>/poll?since=<sequência>`. O server segura a resposta por até 25 s e responde assim que há novidade.
- O server guarda na memória a última sequência de cada categoria por canal, então nada se perde entre duas consultas. Se ele reiniciou, responde `resync: true` e o web recarrega o que está na tela.
- Ao reconectar depois de uma queda (rede, deploy, 502), o web também recarrega, porque pode ter perdido avisos.
- Vale para o canal do workspace e para o canal da pessoa (ADR 0028).

## Consequências

- Unidirecional e leve, sem lib nova nem protocolo novo nos proxies. A edição ao vivo continua só no Hocuspocus.
- Com mais de uma instância do server, cada uma só avisa os próprios clientes. Para escalar horizontalmente, trocar o `EventEmitter` por `LISTEN/NOTIFY` do Postgres, sem mudar o protocolo.
- Um membro removido segue conectado até a conexão cair, mas só recebe nomes de categorias; os dados continuam protegidos na API.
- Duas conexões HTTP (workspace e pessoa), só na aba visível: 5 s depois de escondida, a aba solta as duas, e ao voltar reconecta e recarrega. Em HTTP sem TLS o navegador abre no máximo 6 conexões por endereço, somando as abas; sem isso, 3 abas travavam o app no self-host local. No HTTP/2 (Caddy ou tunnel) esse limite não pesa.
- Três janelas visíveis ao mesmo tempo no mesmo navegador, em HTTP sem TLS, ainda chegam ao limite.
