# 0042 — Avisos para Slack, Discord, Teams ou uma URL

- **Status:** aceito (pedido do Eduardo em 17/12/2026)
- **Data:** 17/12/2026

## Contexto

Quem não está com o Tramaki aberto só sabe de uma publicação pela notificação dele mesmo. Times combinam as coisas num canal, e automações próprias precisam saber quando o Publicado muda.

## Decisão

- **Admin e dono do workspace configuram** na aba Integrações, até 20 avisos. Cada um escolhe os eventos (página publicada, pedido de publicação) e se inclui spaces restritos (desligado por padrão, porque o título aparece no canal).
- **O conteúdo da página não vai**, só quem fez, o título, o space, a revisão e o link.
- **Slack, Discord e Teams** recebem a mensagem no formato deles. Nome e título são escapados: não viram menção nem link.
- **URL própria** recebe um JSON assinado no padrão [Standard Webhooks](https://www.standardwebhooks.com/) (HMAC-SHA256). A chave aparece uma vez, na criação.
- **O endereço é um segredo**, porque quem o tem escreve no canal: fica cifrado no banco, e a tela, o log e a atividade mostram só o host.
- **Fila no banco, na transação do evento.** O que foi desfeito não avisa, e reiniciar o server não perde aviso. Se o destino falha, são mais 4 tentativas em cerca de 2 h e 40 min, com o mesmo `webhook-id`. Recusa (4xx) não é repetida. O resultado da última entrega aparece na tela.
- **Proteção contra SSRF:** só https e só endereços da internet. O IP é conferido na hora de conectar, e a conexão vai para o IP conferido. Redirecionamento não é seguido, a resposta não é lida e o prazo é de 10 s.
- No self-host, `WEBHOOK_PRIVATE_NETWORK=true` libera a rede interna e http, para quem tem, por exemplo, um n8n no mesmo servidor. É decisão do dono da instalação, não do admin do workspace.

## Alternativas

- **Conferir o DNS antes e chamar `fetch` depois:** o DNS pode responder outro IP na segunda vez.
- **App oficial em cada serviço:** exige aprovação e instalação em três lojas para mandar uma mensagem.
- **Um evento para cada ação da auditoria:** viraria barulho no canal. Novos eventos entram quando alguém precisar.

## Consequências

- Um aviso pode chegar repetido, se o destino recebeu mas a resposta se perdeu: quem integra confere o `webhook-id`.
- Trocar o `BETTER_AUTH_SECRET` exige colar os endereços de novo.
- O Teams usa Fluxos de trabalho; os conectores antigos do Office 365 foram aposentados pela Microsoft.
