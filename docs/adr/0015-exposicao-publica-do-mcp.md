# 0015 — Exposição pública só do MCP (opção B)

- **Status:** aceito
- **Data:** 13/12/2026

## Contexto

Na cloud (Pi), `app.staging.tramaki.com` só atende a LAN/VPN: de fora, o Caddy responde 403. Agentes que rodam na nuvem (ChatGPT, claude.ai) precisam chegar no `/mcp` e nos endpoints de máquina do OAuth. Alternativas avaliadas com o Eduardo em 13/12: (A) manter tudo na LAN/VPN, servindo só agentes locais; (B) expor só o que as máquinas usam; (C) expor o app inteiro. Escolha: **B**.

## Decisão

Ficam públicos, no mesmo host do app (o recurso OAuth é `PUBLIC_URL/mcp`):

| Caminho                                     | Por quê                                                               |
| ------------------------------------------- | --------------------------------------------------------------------- |
| `/mcp`                                      | Endpoint dos agentes; sem token responde `401` e nenhum dado          |
| `/.well-known/oauth-protected-resource/*`   | Descoberta do servidor de autorização (RFC 9728)                      |
| `/.well-known/oauth-authorization-server/*` | Metadados do OAuth (RFC 8414)                                         |
| `/api/auth/oauth2/token`                    | Troca do code e renovação do token (chamada do app, não do navegador) |
| `/api/auth/oauth2/revoke`                   | O app pode revogar o próprio token                                    |
| `/api/auth/jwks`                            | Chaves públicas para validar os tokens                                |

Continua só na LAN/VPN: a interface, `/login`, `/consent` e `/api/auth/oauth2/authorize`. A autorização acontece no navegador da pessoa, que já está na rede; assim, ninguém de fora consegue nem tentar login. O CIMD não precisa de caminho público: é o Tramaki que busca o documento do app (saída HTTPS).

Proteções no app:

- **Rate limit por agente** (pessoa + app) no `/mcp`, em memória, janela de 1 minuto: `MCP_RATE_LIMIT` (padrão 120). Acima disso, `429` com `Retry-After`. O token endpoint já tem o rate limit do Better Auth.
- **Log** de cada pedido ao `/mcp`: método JSON-RPC, nome da tool, app e pessoa (nunca token nem conteúdo).
- Desconectar um app corta o acesso na hora (consentimento exigido a cada pedido, issue #96).

Referência para o Caddy (o arquivo real fica no Pi, aplicado pela sessão `pi-tramaki`):

```caddy
app.staging.tramaki.com {
	@machine path /mcp /.well-known/oauth-protected-resource/* /.well-known/oauth-authorization-server/* /api/auth/oauth2/token /api/auth/oauth2/revoke /api/auth/jwks
	handle @machine {
		reverse_proxy 127.0.0.1:<porta do web>
	}
	@lan remote_ip <faixas da LAN e da VPN>
	handle @lan {
		reverse_proxy 127.0.0.1:<porta do web>
	}
	respond 403
}
```

## Consequências

- O smoke do deploy confere de fora: `/mcp` sem token = `401`, descoberta = `200`, `/` e `/api/auth/oauth2/authorize` = `403`.
- Conectar um agente exige estar na LAN/VPN **no momento da autorização**; depois o agente funciona de qualquer lugar até a pessoa desconectar.
- O rate limit em memória vale para um processo só; se o server escalar, ele vai para o Postgres ou para o proxy.
