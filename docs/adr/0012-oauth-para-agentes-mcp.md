# 0012 — OAuth 2.1 para agentes MCP

- **Status:** aceito
- **Data:** 13/12/2026

## Contexto

Na Fase 2, agentes de IA (Claude Code, ChatGPT, Cursor etc.) se conectam ao Tramaki pelo MCP e agem em nome de uma pessoa. A spec MCP 2026-07-28 pede OAuth 2.1 com PKCE, metadados de descoberta (RFC 9728 e RFC 8414) e identificação do cliente por Client ID Metadata Document (CIMD). O `CLAUDE.md` já fixa o Better Auth com o plugin `mcp()` (issue #93).

## Decisão

- Plugins `jwt()`, `mcp()` e `cimd()` do Better Auth 1.7.30 (`@better-auth/mcp`, `@better-auth/cimd`, `@better-auth/oauth-provider`). O Tramaki é o authorization server e o recurso protegido é `<PUBLIC_URL>/mcp`.
- **Clientes só por CIMD:** o `client_id` é a URL HTTPS do documento de metadados do agente, buscada com validação de DNS (só IPs públicos) e sem seguir redirects. **Registro dinâmico (DCR) desligado:** ninguém cria clientes no banco sem um documento público.
- **Só `authorization_code` (com PKCE S256) e `refresh_token`.** Sem `client_credentials`: todo token age em nome de uma pessoa, com as permissões dela no workspace.
- **Scopes:** `wiki:read`, `wiki:draft` e `promotion:request` (ARCHITECTURE, seção 5), mais os do OIDC. Não existe scope para aprovar promoção nem para editar a Produção (regra 3).
- Login e consentimento são telas do web (`/login` e `/consent`). O `/login` recebe a query assinada do authorize e o client do Better Auth a reenvia no login; o server segue direto para o consentimento.
- Metadados na raiz do domínio: `/.well-known/oauth-protected-resource/mcp` e `/.well-known/oauth-authorization-server/api/auth`, montados no Express fora do prefixo `/api`.
- **MCP só com HTTPS** (ou `localhost` no dev), como exige o OAuth 2.1. Self-host em HTTP puro na LAN sobe sem o MCP; o `compose.caddy.yaml` resolve.

## Consequências

- Os access tokens são JWT assinados com chaves do `jwks`, cuja chave privada é cifrada com o `BETTER_AUTH_SECRET`. Trocar o segredo exige apagar as linhas do `jwks` (o server gera outra) e os agentes precisam conectar de novo.
- Nove tabelas novas (migration `0009_oauth_mcp`), no formato dos plugins.
- O endpoint `/mcp` (issue #94) valida o token com `requireMcpAuth`. A exposição pública só do MCP e da descoberta, com a UI restrita à LAN/VPN, fica na issue #97.
