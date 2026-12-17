# 0037 — Avisos no aparelho com o app fechado

- **Status:** aceito (pedido do Eduardo em 17/12/2026)
- **Data:** 17/12/2026

## Contexto

As notificações (ADR 0028) só aparecem com o Tramaki aberto. Quem usa o app instalado no celular só descobria um pedido ou uma menção ao abrir.

## Decisão

- **Web Push**, ligado por pessoa e por aparelho no painel de notificações. Vem desligado.
- **O aviso diz o workspace, quem fez e o tipo.** Nomes de página e de space e o texto de comentários ficam de fora, porque o aviso aparece com a tela bloqueada. O toque abre o lugar certo, com as permissões de sempre.
- **O conteúdo vai cifrado** (RFC 8291): Google, Mozilla, Apple e Microsoft entregam sem conseguir ler.
- **Sem configuração:** a chave de assinatura (VAPID) nasce no primeiro uso e fica no banco, cifrada com chave derivada do `BETTER_AUTH_SECRET`. Se o segredo mudar, nasce outra e os aparelhos se inscrevem de novo ao abrir o app.
- **A inscrição pertence à sessão.** Sair da conta, trocar a senha, bloquear a conta ou deixar a sessão vencer encerra os avisos. Outra conta no mesmo navegador precisa ligar os dela.
- **O server só envia para os serviços de push conhecidos.** O endereço vem do navegador; sem a lista, alguém poderia apontar o server para a rede interna.
- Sem biblioteca nova: são duas operações do `node:crypto`, conferidas com o exemplo da RFC.

## Consequências

- O navegador exige **HTTPS** (ou `localhost`). Numa rede local por `http`, a opção aparece desligada com o motivo.
- No iPhone e no iPad, só com o app na Tela de Início.
- O server precisa alcançar a internet na porta 443. Sem isso, o aviso no aparelho não chega e o do app continua.
- Se o envio falhar, não há nova tentativa: a notificação já está no app.
- `push_subscription` não tem `workspace_id`: é da conta, como as sessões.
