# 0010 — Email da cloud pelo Cloudflare Email Service

- **Status:** aceito
- **Data:** 13/12/2026

## Contexto

O ADR 0004 deixou o SMTP opcional e genérico. A cloud (staging e produção) precisa enviar convites, verificação de email e reset de senha. A SHYLAND DEV também precisa de caixas de email (`noreply@`, `support@`, `contact@` e uma por pessoa) para `tramaki.com`, `shyland.dev` e `dudushy.dev`. Os três domínios já estão na mesma conta da Cloudflare.

## Alternativas

- **A.** Cloudflare Email Service (plano Workers Paid, US$ 5/mês por conta) para envio, Email Routing para recebimento e o [Mailflare](https://github.com/hieunc229/mailflare) (AGPL-3.0, Worker na mesma conta) como caixa de entrada web.
- **B.** Resend para envio e outro serviço para as caixas. Mais um fornecedor e mais uma conta para manter.
- **C.** Google Workspace. Cobra por usuário, e cada endereço de pessoa vira uma licença.

## Decisão

Opção **A**.

- O Tramaki envia **direto por SMTP** do Cloudflare Email Service, sem passar pelo Mailflare: `smtp.mx.cloudflare.net`, porta `465` com TLS implícito (sem STARTTLS na 587), usuário literal `api_token` e senha = API token com a permissão **Email Sending: Edit**.
- Remetente: `Tramaki <noreply@tramaki.com>`. O domínio passou pelo on-board do Email Sending (SPF, DKIM e DMARC em `cf-bounce.tramaki.com`).
- Nada muda no código: o `nodemailer` do ADR 0004 já fala SMTP. É só configuração no `.env` do servidor da cloud. O token nunca vai para o repositório.
- O Mailflare roda fora deste repo (`shyland-dev/mailflare`, em `mail.shyland.dev`) e não é dependência do Tramaki.

## Consequências

- Cota da conta: 3.000 emails/mês incluídos, depois US$ 0,35 por mil; até 50 destinatários e 25 MiB por mensagem.
- O DMARC dos três domínios está em `p=reject`: email que não sair pelo Cloudflare com esses domínios é recusado.
- O self-host segue livre: qualquer SMTP serve, ou nenhum (ADR 0004).
