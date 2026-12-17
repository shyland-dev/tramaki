# AI agents (MCP)

[Português](mcp.md)

Tramaki ships an [MCP](https://modelcontextprotocol.io) server at `https://YOUR-TRAMAKI/mcp`. Agents such as Claude Code, ChatGPT, Cursor and Kiro use it to read the wiki and write drafts, always on behalf of a person who authorized them.

**What an agent can and cannot do:**

- Read Staging and Production, the Map and search in the person's workspaces (with their role in each one).
- Write **to Staging only**. Every write becomes a revision with origin `mcp` and shows up in Activity as "App (by Person)".
- **Request** publication of a draft. Approving is always done by a person (`reviewer`, `admin` or `owner`).
- While a live session is open on a page, the agent can only read it.

## 1. Requirements

- **HTTPS:** `PUBLIC_URL` must start with `https://` (or be `localhost` in dev). Otherwise `/mcp` answers 404 and the **Integrations** tab says MCP is off.
- **The app must support OAuth with CIMD** (Client ID Metadata Document, MCP spec 2025-11 onwards): the app identifies itself by a public URL describing it. Tramaki does not accept dynamic client registration (DCR).
- The Tramaki server needs outbound HTTPS to fetch the app's document on first connection.
- On first use the app opens the Tramaki login **in the browser** of the person authorizing it. That browser must reach Tramaki.

## 2. Connect

The MCP URL and these steps are also in the app, in the **Integrations** tab of any workspace.

### Claude Code

```sh
claude mcp add --transport http tramaki https://YOUR-TRAMAKI/mcp
```

Then, in Claude Code, open `/mcp`, pick `tramaki` and sign in.

### ChatGPT

In **Settings → Apps & Connectors → Advanced**, turn on developer mode. Create a connector with the MCP URL and OAuth authentication. When connecting, ChatGPT opens the Tramaki login.

### Cursor

In `~/.cursor/mcp.json` (or `.cursor/mcp.json` in the project):

```json
{
  "mcpServers": {
    "tramaki": { "url": "https://YOUR-TRAMAKI/mcp" }
  }
}
```

In **Settings → MCP**, click **Connect** on `tramaki`.

### Kiro

In `~/.kiro/settings/mcp.json` (or `.kiro/settings/mcp.json` in the project), the same snippet as Cursor. Kiro opens the login on first connection.

### Other clients

Any MCP client with Streamable HTTP and OAuth (CIMD) works: it discovers everything else from the `401` on `/mcp` and from `/.well-known/oauth-protected-resource/mcp`.

## 3. Permissions (scopes)

The consent screen shows what the app asked for:

| Scope               | What it grants                                                                                                                      |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `wiki:read`         | `list_workspaces`, `get_workspace_map`, `read_page` (Staging or Production), `list_revisions` and `search_pages` (words or meaning) |
| `wiki:draft`        | `create_page` and `update_page` (needs the `version` it read; refused if Staging changed or a live session is open)                 |
| `promotion:request` | `request_publication` (opens the request; a person reviews it)                                                                      |

Agents read and write Markdown; `[[Title]]` links to the page with that title (if it does not exist yet, the link starts working once it is created, with no need to save again) and `@[Name]` mentions the person with that name, who gets a notification (a name shared by two people in the space stays as text). A code block with the `mermaid` language is shown as a diagram when the page is read.

## 4. Disconnect

In the **Integrations** tab, under **Apps you authorized**, click **Disconnect**. The app loses access immediately, in all of the person's workspaces. To use it again, connect and authorize again.

## 5. Exposing only MCP

If Tramaki lives on an internal network and only outside agents need to reach it, the proxy can expose just these paths to the internet:

- `/mcp`
- `/.well-known/oauth-protected-resource/*` and `/.well-known/oauth-authorization-server/*`
- `/api/auth/oauth2/token`, `/api/auth/oauth2/revoke` and `/api/auth/jwks`

Everything else (the UI, `/login`, `/consent` and `/api/auth/oauth2/authorize`) can stay internal or behind a VPN: authorization happens in the person's browser, which is already on that network. Without a token, `/mcp` answers `401` with no data.

## 6. Troubleshooting

- **`404` on `/mcp`:** `PUBLIC_URL` is not HTTPS.
- **The app does not connect or open the login:** it probably does not support CIMD (only dynamic registration).
- **`401` after it used to work:** access was disconnected, or the token expired and could not be refreshed. Connect again.
- **Changed `BETTER_AUTH_SECRET`:** the token signing key is encrypted with it. Delete the rows of the `jwks` table (Tramaki creates a new one) and reconnect the apps.
