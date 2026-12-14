# 0010 — Email da cloud pelo Cloudflare Email Service

- **Status:** aceito
- **Data:** 13/12/2026

## Contexto

O ADR 0004 deixou o SMTP opcional e genérico. A cloud (staging e produção) precisa enviar convites, verificação de email e reset de senha. O domínio `tramaki.com` já está na Cloudflare.

## Alternativas

- **A.** Cloudflare Email Service (plano Workers Paid, US$ 5/mês por conta) para envio e Email Routing para recebimento.
- **B.** Resend para envio. Mais um fornecedor e mais uma conta para manter.
- **C.** Google Workspace. Cobra por usuário, e cada endereço de pessoa vira uma licença.

## Decisão

Opção **A**.

- O Tramaki envia **direto por SMTP** do Cloudflare Email Service: `smtp.mx.cloudflare.net`, porta `465` com TLS implícito (sem STARTTLS na 587), usuário literal `api_token` e senha = API token com a permissão **Email Sending: Edit**.
- Remetente: `Tramaki <noreply@tramaki.com>`. O domínio passou pelo on-board do Email Sending (SPF, DKIM e DMARC em `cf-bounce.tramaki.com`).
- Nada muda no código: o `nodemailer` do ADR 0004 já fala SMTP. É só configuração no `.env` do servidor da cloud. O token nunca vai para o repositório.

## Consequências

- Cota da conta: 3.000 emails/mês incluídos, depois US$ 0,35 por mil; até 50 destinatários e 25 MiB por mensagem.
- O DMARC do domínio está em `p=reject`: email que não sair pelo Cloudflare com esse domínio é recusado.
- O self-host segue livre: qualquer SMTP serve, ou nenhum (ADR 0004).
