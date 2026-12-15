# 0026 — SSO por workspace (OIDC e SAML)

- **Status:** aceito (decisão do Eduardo em 15/12/2026: livre no self-host; na cloud, só em plano pago quando o billing existir)
- **Data:** 15/12/2026

## Contexto

O ROADMAP (Fase 4) pede SSO (OIDC/SAML). Empresas querem que o time entre pelo provedor de identidade que já usam (Okta, Entra ID, Google Workspace, Keycloak) e que quem sai da empresa perca o acesso por lá. O login social (GitHub, Google, Microsoft) é configurado por instância no `.env`; o SSO precisa ser por workspace, porque uma instância (e a cloud) atende várias empresas.

## Decisão

- **Plugin oficial `@better-auth/sso`** (MIT, mesma versão do `better-auth`). Ele faz o OIDC (com PKCE) e o SAML 2.0 (`samlify`), guarda os provedores na tabela `sso_provider` (migration 0013, só aditiva) e expõe `/api/auth/sign-in/sso` e os callbacks.
- **Provedor pertence a um workspace:** só admin e dono cadastram, verificam e removem, pelas rotas `/api/workspaces/:id/sso/providers`. A rota do plugin que criaria provedor "pessoal" (sem workspace) é bloqueada.
- **Domínio provado por DNS:** cada provedor tem um domínio de email e só passa a valer depois de um registro TXT `_tramaki-sso-<id>.<domínio>`. Sem isso, um workspace poderia reivindicar o domínio de outra empresa (ou o `gmail.com`) e tomar contas.
- **Entrada no workspace:** depois do login por SSO, quem tem email do domínio vira membro com o **papel padrão do provedor** (leitor, editor ou revisor; admin só por decisão de alguém). Vale só o provedor usado no login, e só se o domínio dele for o do email: um provedor de `a.com` não coloca ninguém num workspace pelo domínio `b.com`. No login social, vale o email confirmado pelo provedor. Convite pendente decide o papel, e quem já é membro fica como está. A entrada vai para a atividade (`member.joined`, "pelo SSO").
- **OIDC:** a tela pede emissor, client ID e client secret; o server lê `/.well-known/openid-configuration` só de URL https de host público (sem SSRF para a rede interna).
- **SAML:** a tela pede o XML de metadados do provedor; o Tramaki mostra a URL do ACS e a dos metadados dele (SP). Assertions assinadas e resposta ligada ao pedido (sem login iniciado pelo provedor), padrões do plugin.
- **Liga e desliga:** `SSO_ENABLED` (padrão `true`). Na cloud, quando o billing existir (ADR 0023), o SSO passa a depender do plano.

## Consequências

- **Sem `.env` por empresa:** cada workspace configura o próprio provedor pela tela.
- **Segredo do OIDC no banco:** o client secret fica na tabela `sso_provider`, como os tokens das contas sociais na tabela `account` do Better Auth. Quem lê o banco já tem tudo; backups do banco devem ser tratados como sigilosos.
- **Saída da empresa:** desativar a pessoa no provedor impede novos logins; a sessão já aberta dura até expirar, e tirar do workspace continua sendo pela aba Membros. Provisionamento automático (SCIM) fica para depois, se pedirem.
- **Domínio compartilhado:** dois workspaces que provarem o mesmo domínio recebem a pessoa nos dois.
