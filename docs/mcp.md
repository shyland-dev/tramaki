# Agentes de IA (MCP)

[English](mcp.en.md)

O Tramaki tem um servidor [MCP](https://modelcontextprotocol.io) em `https://SEU-TRAMAKI/mcp`. Com ele, agentes como Claude Code, ChatGPT, Cursor e Kiro leem a wiki e escrevem rascunhos, sempre em nome de uma pessoa que autorizou o acesso.

**O que o agente pode e não pode:**

- Lê o Staging e a Produção, o Mapa e a busca dos workspaces da pessoa (com o papel dela em cada um).
- Escreve **só no Staging**. Toda escrita vira uma revisão com a origem `mcp` e aparece na Atividade como "App (por Pessoa)".
- Pode **pedir** a publicação de um rascunho. Aprovar é sempre de uma pessoa (`reviewer`, `admin` ou `owner`).
- Com uma sessão ao vivo aberta na página, o agente só lê até as pessoas saírem.

## 1. Requisitos

- **HTTPS:** a `PUBLIC_URL` precisa começar com `https://` (ou ser `localhost` em dev). Sem isso o `/mcp` responde 404 e a aba **Integrações** avisa que o MCP está desligado.
- **O app precisa suportar OAuth com CIMD** (Client ID Metadata Document, spec MCP 2025-11 em diante): o app se identifica por uma URL pública com os dados dele. O Tramaki não aceita registro dinâmico de clientes (DCR).
- O servidor do Tramaki precisa sair para a internet (HTTPS) para ler o documento do app na primeira conexão.
- No primeiro acesso, o app abre o login do Tramaki **no navegador** de quem vai autorizar. Esse navegador precisa alcançar o Tramaki.

## 2. Conectar

A URL do MCP e o passo a passo também estão no app, na aba **Integrações** de qualquer workspace.

### Claude Code

```sh
claude mcp add --transport http tramaki https://SEU-TRAMAKI/mcp
```

Depois, no Claude Code, abra `/mcp`, escolha `tramaki` e faça login.

### ChatGPT

Em **Configurações → Apps e conectores → Avançado**, ative o modo de desenvolvedor. Crie um conector com a URL do MCP e autenticação OAuth. Ao conectar, o ChatGPT abre o login do Tramaki.

### Cursor

Em `~/.cursor/mcp.json` (ou `.cursor/mcp.json` no projeto):

```json
{
  "mcpServers": {
    "tramaki": { "url": "https://SEU-TRAMAKI/mcp" }
  }
}
```

Em **Settings → MCP**, clique em **Connect** no `tramaki`.

### Kiro

Em `~/.kiro/settings/mcp.json` (ou `.kiro/settings/mcp.json` no projeto), o mesmo trecho do Cursor. O Kiro abre o login na primeira conexão.

### Outros clientes

Qualquer cliente MCP com Streamable HTTP e OAuth (CIMD) funciona: ele descobre o resto pelo `401` do `/mcp` e por `/.well-known/oauth-protected-resource/mcp`.

## 3. Permissões (scopes)

Na tela de consentimento a pessoa vê o que o app pediu:

| Scope               | O que libera                                                                                                                           |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `wiki:read`         | `list_workspaces`, `get_workspace_map`, `read_page` (Staging ou Produção), `list_revisions` e `search_pages` (palavras ou significado) |
| `wiki:draft`        | `create_page` e `update_page` (exige o `version` lido; recusa se o Staging mudou ou se há sessão ao vivo aberta)                       |
| `promotion:request` | `request_publication` (abre o pedido; uma pessoa revisa)                                                                               |

O agente lê e escreve Markdown; `[[Título]]` vira link para a página com esse título (se ela ainda não existe, passa a valer quando for criada, sem salvar de novo) e `@[Nome]` menciona a pessoa com esse nome, que recebe uma notificação (nome repetido no space fica como texto). Um bloco de código com a linguagem `mermaid` aparece como diagrama na leitura.

## 4. Desconectar

Na aba **Integrações**, em **Apps que você autorizou**, clique em **Desconectar**. O app perde o acesso na hora, em todos os workspaces da pessoa. Para voltar, é preciso conectar e autorizar de novo.

## 5. Expor só o MCP

Se o Tramaki fica numa rede interna e só os agentes de fora precisam chegar nele, o proxy pode liberar apenas estes caminhos para a internet:

- `/mcp`
- `/.well-known/oauth-protected-resource/*` e `/.well-known/oauth-authorization-server/*`
- `/api/auth/oauth2/token`, `/api/auth/oauth2/revoke` e `/api/auth/jwks`

O resto (a interface, `/login`, `/consent` e `/api/auth/oauth2/authorize`) pode ficar só na rede interna ou na VPN: a autorização acontece no navegador da pessoa, que já está nessa rede. Sem token, o `/mcp` responde `401` sem nenhum dado.

## 6. Problemas comuns

- **`404` no `/mcp`:** a `PUBLIC_URL` não é HTTPS.
- **O app não conecta e não abre o login:** ele provavelmente não suporta CIMD (só registro dinâmico).
- **`401` depois de funcionar:** o acesso foi desconectado ou o token expirou e não pôde ser renovado. Conecte de novo.
- **Trocou o `BETTER_AUTH_SECRET`:** a chave que assina os tokens é cifrada com ele. Apague as linhas da tabela `jwks` (o Tramaki cria uma nova) e reconecte os apps.
