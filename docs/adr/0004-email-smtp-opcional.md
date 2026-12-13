# 0004 — Email por SMTP opcional

- **Status:** aceito
- **Data:** 12/12/2026

## Contexto

Convites, verificação de email e reset de senha usam email. O self-host precisa funcionar sem nenhum serviço externo.

## Alternativas

- **A.** SMTP opcional via `nodemailer` (MIT-0), configurado por variáveis de ambiente. Sem SMTP, o convite mostra um link para o admin copiar e o reset de senha por email fica desativado.
- **B.** SMTP obrigatório. Fluxos completos, mas o self-host passa a depender de um servidor de email.

## Decisão

Opção **A**. A verificação de email só é exigida quando o SMTP está configurado.

## Consequências

- Sem SMTP, quem esquecer a senha depende de um admin (fluxo de redefinição pelo admin fica para depois).
- Links de convite e de reset são segredos: nunca vão para log.
