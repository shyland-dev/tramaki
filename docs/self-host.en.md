# Self-hosting Tramaki

[Português](self-host.md)

This guide runs Tramaki on your own server, under your company's domain (e.g. `https://wiki.company.com`), without building anything: ready-made images live in the GitHub Container Registry (GHCR), for `linux/amd64` and `linux/arm64`. Decision in [ADR 0011](adr/0011-imagens-do-self-host.md) (Portuguese).

## No domain and no email: Cloudflare Tunnel in one command

To try Tramaki or use it on your own, with no domain, no SMTP and no open ports on your router, use the interactive script. It opens a free Cloudflare _quick tunnel_ (`https://<random>.trycloudflare.com`, no account needed), writes the `.env`, starts Tramaki with the right address and checks that it is up.

You only need Docker with the Compose plugin, plus `curl` or `wget`. It works on Linux, macOS, WSL and Git Bash on Windows (with Docker Desktop running).

### Install or update in one command

If you have never downloaded the repository, the installer does everything: it checks Git and Docker (and explains how to install whatever is missing), downloads Tramaki to `~/tramaki` at the latest version (or just fetches new versions if it is already there) and opens the script above. The same command installs and updates.

Linux, macOS, WSL or Git Bash:

```sh
curl -fsSL https://raw.githubusercontent.com/shyland-dev/tramaki/staging/scripts/install.sh | bash
```

Windows, in CMD or PowerShell (requires [Git for Windows](https://git-scm.com/download/win), which ships Git Bash):

```bat
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/shyland-dev/tramaki/staging/scripts/install.ps1 | iex"
```

To download to another folder, set `TRAMAKI_DIR` (e.g. `curl ... | TRAMAKI_DIR=/opt/tramaki bash`). Arguments after `bash -s --` go to the script (e.g. `curl ... | bash -s -- status`).

### With the repository already downloaded

```sh
git clone https://github.com/shyland-dev/tramaki.git
cd tramaki
bash scripts/self-host-tunnel.sh          # asks for version and port; Enter accepts the default
```

The script:

- generates the secrets in `.env` (mode 600) and keeps the ones that already exist; before changing an existing `.env`, it saves a backup to `.env.bak-<date>`;
- lets you pick the version (GitHub releases, or `build` to compile the code in the folder) and a free port;
- binds the port to this machine only (`WEB_BIND=127.0.0.1`): outside access only goes through the tunnel;
- writes the tunnel URL to `PUBLIC_URL`, which sign-in and MCP require.

The installer always opens the newest menu, even with an older version installed. Run it again while the app is up and the script shows the current version and address, then offers a menu: **update** to another version, **fix the address**, **shut down** or show the status. Before updating, you choose whether to take a database backup (recommended: `backups/tramaki-<date>.dump`, kept out of Git; to restore, see [Restore](#restore)) or go on without one. Without a backup, you cannot [roll back](#rolling-back). Then, in a Git clone with no local changes, it moves the repo files to the tag of the chosen version.

Other commands: `update` (straight to the update; with `--no-backup`, no database backup), `status` (containers and address), `url` (just the address), `stop` (stops everything and keeps the data) and `--yes` (no questions; with the app up, it only fixes the address). After the first run, `docker compose ps`, `logs` and `down` already include the tunnel, with no `-f`.

Limitations of this mode:

- **The address changes** every time the tunnel restarts (e.g. after a reboot). Run the script again and it fixes `PUBLIC_URL`. `status` warns you when they differ.
- **The address may stop responding** while the container is still running (e.g. the computer slept or lost its network). The script tests the address and opens another one if needed. Sign-in only works through the public address: on `localhost`, the server refuses it with `Invalid origin`.
- **The installed app (PWA) belongs to the address it was installed from.** When the address changes, the old one shows "no connection" and the old version: install it again from the new address. Drafts written offline stay only in the browser, under the old address.
- **Sign-up is open:** anyone with the address can create an account. Without an invitation, they cannot see your workspaces. [Administration](#administration) lets you accept invited people only.
- **No email:** no sign-up confirmation and no "forgot password". To invite someone, copy the link under Members.
- The _quick tunnel_ is free, with no uptime guarantee: it is meant for testing and personal use. For a team, follow the guide below with a domain. On Cloudflare, that can be a _named tunnel_ pointing to `http://127.0.0.1:<WEB_PORT>`.

## 1. Requirements

- A Linux server with Docker 24+ and the Compose plugin (`docker compose version`).
- 1.5 GB of free RAM is enough for a small team (Postgres, server, collab and web). Semantic search uses ~400 MB of that; with `SEMANTIC_SEARCH=false`, 1 GB is enough.
- A domain or subdomain you control (e.g. `wiki.company.com`).
- For HTTPS with Caddy: ports 80 and 443 open to the internet.

## 2. Get the files

You don't need the source code, only the compose files. The simplest way is to clone the version you want:

```sh
git clone --depth 1 --branch v1.0.0 https://github.com/shyland-dev/tramaki.git
cd tramaki
```

Replace `v1.0.0` with the version you will run (see _Releases_ on GitHub).

## 3. Configure `.env`

```sh
cp .env.example .env
```

Edit `.env`. The minimum for self-hosting:

| Variable             | Value                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------- |
| `TRAMAKI_VERSION`    | Image version, e.g. `1.0.0` (or `1.0` to get 1.0.x fixes)                                         |
| `PUBLIC_URL`         | The final address, with `https://` and no trailing slash: `https://wiki.company.com`              |
| `POSTGRES_PASSWORD`  | Generate with `openssl rand -hex 24`                                                              |
| `BETTER_AUTH_SECRET` | Generate with `openssl rand -hex 32`                                                              |
| `COLLAB_SECRET`      | Generate with `openssl rand -hex 32` (different from the previous one)                            |
| `ADMIN_EMAILS`       | Optional: your email, to open [Administration](#administration)                                   |
| `WEB_PORT`           | App port on the server. `.env.example` ships `4200` (the dev port); the examples below use `8080` |

Keep the secrets safe: without `BETTER_AUTH_SECRET` everyone has to sign in again, and without `POSTGRES_PASSWORD` you can't reach the database. Never commit `.env` to a repository.

## 4. Domain

In your domain's DNS, create a record pointing to the server:

- `A` `wiki.company.com` → the server's IPv4 (and `AAAA` if it has IPv6).

Wait until the name resolves (`dig +short wiki.company.com`) before going on: the HTTPS certificate depends on it.

## 5. Start with HTTPS

Tramaki needs HTTPS (session cookies and the PWA). Pick one option.

### Option A: no proxy on the server (Caddy included)

`compose.caddy.yaml` adds [Caddy](https://caddyserver.com), which issues and renews the Let's Encrypt certificate by itself. In `.env`:

```sh
TRAMAKI_DOMAIN=wiki.company.com
```

Then start:

```sh
docker compose -f compose.yaml -f compose.caddy.yaml up -d
```

### Option B: you already have a reverse proxy

Start only Tramaki and point your proxy to the web port. With the proxy on the same server, set `WEB_BIND=127.0.0.1` in `.env` so the port isn't exposed to the network.

```sh
docker compose up -d
```

Caddy installed on the server (`/etc/caddy/Caddyfile`):

```caddy
wiki.company.com {
	reverse_proxy 127.0.0.1:8080
}
```

nginx (you handle the certificate, e.g. with certbot). `/collab` uses WebSocket:

```nginx
server {
  listen 443 ssl;
  server_name wiki.company.com;
  # ssl_certificate ... ; ssl_certificate_key ... ;

  location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 1h;
  }
}
```

With Traefik, a router to the `web` service on container port 80 is enough; WebSocket works with no extra config.

If the proxy runs on another machine with a public IP, add its IP to `TRUSTED_PROXIES` (the default already trusts private ranges). That way the login rate limit uses each person's real IP.

### Check

```sh
docker compose ps              # everything "running" or "healthy"
curl -s https://wiki.company.com/api/health
```

Open `https://wiki.company.com`, create your account and then your team's workspace (its creator becomes the owner). Everyone else joins by invitation.

## 6. Optional

### Sign in with GitHub, Google or Microsoft

Create an OAuth app with the provider and fill `*_CLIENT_ID` and `*_CLIENT_SECRET` in `.env`. Callback URLs:

```
https://wiki.company.com/api/auth/callback/github
https://wiki.company.com/api/auth/callback/google
https://wiki.company.com/api/auth/callback/microsoft
```

Each button only shows up when both id and secret are set.

### Company single sign-on (SSO)

Admins and the owner set up the company's identity provider (Okta, Entra ID, Google Workspace, Keycloak...) in the workspace's **Members** tab, over OIDC or SAML 2.0, without touching `.env`:

1. Pick the type, the email domain (e.g. `company.com`) and the role for new people.
2. OIDC: issuer (https URL), client ID and client secret. SAML: paste the provider's metadata XML.
3. Register at the provider the URL the screen shows (OIDC redirect, or SAML ACS and metadata).
4. Create the TXT record the screen shows in the domain's DNS and click **Verify domain**. Until then, nobody signs in through that provider.

After that, anyone who uses **Sign in with SSO** with an email from the domain joins the workspace with the chosen role. People with a pending invitation keep the invitation's role. `SSO_ENABLED=false` turns SSO off.

### Semantic search

The **Search** tab and the MCP `search_pages` tool find pages by meaning ("how do I request time off?" finds "Leave request"), in English and Portuguese. The model (paraphrase-multilingual-MiniLM-L12-v2, Apache-2.0) runs inside the server and ships in the image: no text leaves your server and no internet is needed.

- Requires pgvector in Postgres. The compose image `ghcr.io/shyland-dev/tramaki-postgres` already has it. On your own Postgres, install pgvector and, if the Tramaki user is not a superuser, run `CREATE EXTENSION IF NOT EXISTS vector;` once in the database as a superuser before upgrading.
- Uses ~400 MB of extra RAM. `SEMANTIC_SEARCH=false` turns it off and does not load the model; word search keeps working.
- On startup, the server indexes in the background the pages that changed while it was down. After that, each page is reindexed when it changes.

### Integrations and email from the screen

The GitHub App, GitLab, Jira, Bitbucket and SMTP settings described below can go in `.env` or in [Administration → Integrations](#administration), without touching the server. From the screen, values are stored encrypted in the database and secrets never come back. If both are set, `.env` wins. Email only takes effect after `docker compose restart server`.

### GitHub integration

It turns issue and PR links into cards with title and state (ADR 0019). Each server uses its own GitHub App:

1. On GitHub, go to **Settings → Developer settings → GitHub Apps → New GitHub App** (on your account or organization).
2. **Callback URL** and **Setup URL**: `https://wiki.company.com/api/integrations/github/setup`. Check **Request user authorization (OAuth) during installation**: Tramaki uses it to confirm that whoever installed the app has access to the installation.
3. Uncheck **Webhook → Active** (Tramaki does not use webhooks).
4. **Repository permissions:** **Issues** and **Metadata** read-only, **Contents** and **Pull requests** read and write. Write access is for [publishing to Git](#publish-to-git); if you will not use it, keep **Pull requests** read-only and **Contents** with no access.
5. Create the app, generate a **client secret** and a **private key** (.pem), and fill `.env`: `GITHUB_APP_ID` (App ID), `GITHUB_APP_SLUG` (the name in `github.com/apps/<slug>`), `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET` and `GITHUB_APP_PRIVATE_KEY` (the .pem contents; on a single line, replace line breaks with `\n`).

Then a workspace admin connects it in the **Integrations** tab. Without the five variables, the integration does not show up.

### Publish to Git

Each approved page can also go, as Markdown, to a repository (ADR 0032). With the integration connected, a workspace admin chooses under **Integrations → Publish to Git**: the whole workspace or one space, repository, branch, folder, layout (one directory per page or `.md` files) and whether to send a direct commit or a pull request.

- If the GitHub App already existed, change its permissions to the ones listed above. GitHub asks whoever installed it to accept the change; until then, sending fails with a permission error.
- On a protected branch, use pull requests or allow the app in the branch rules.

### GitLab integration

Only used to [publish to Git](#publish-to-git), on gitlab.com or your company's GitLab. Each server uses its own OAuth app:

1. On GitLab, create the app under **Preferences → Applications** (of an account), in a group's settings or, on self-managed GitLab, under **Admin → Applications**.
2. **Redirect URI**: `https://wiki.company.com/api/integrations/gitlab/callback`. Keep **Confidential** checked.
3. **Scopes**: **api**. It is the smallest GitLab scope that creates commits and merge requests through the API, and it covers everything the account can reach. So connect with an account just for Tramaki, with the **Developer** role on the wiki projects.
4. Copy the **Application ID** and **Secret** to `GITLAB_CLIENT_ID` and `GITLAB_CLIENT_SECRET` in `.env`. For self-managed GitLab, also set `GITLAB_URL` (e.g. `https://gitlab.company.com`); the Tramaki server must be able to reach it.

Then a workspace admin connects it in the **Integrations** tab. The refresh token is stored encrypted, like Jira's. If the branch is protected and the account cannot push to it, use a merge request.

### Jira integration

Jira Cloud issue links (`<site>.atlassian.net/browse/KEY-12`) become cards with summary, status and assignee (ADR 0019). Each server uses its own Atlassian OAuth app:

1. At [developer.atlassian.com/console/myapps](https://developer.atlassian.com/console/myapps/), create an **OAuth 2.0 integration** app.
2. Under **Permissions → Jira API**, add the **read:jira-work** scope (read-only).
3. Under **Authorization → OAuth 2.0 (3LO)**, set the **Callback URL** to `https://wiki.company.com/api/integrations/jira/callback`.
4. Under **Settings**, copy the **Client ID** and **Secret** to `JIRA_CLIENT_ID` and `JIRA_CLIENT_SECRET` in `.env`.

Then a workspace admin connects it in the **Integrations** tab and picks the site on the Atlassian screen. Tramaki reads issues with that account's access and stores the refresh token encrypted, with a key derived from `BETTER_AUTH_SECRET`; if you change that secret, reconnect Jira. Issues from other sites stay as plain links.

### Bitbucket integration

Bitbucket Cloud PR links (`bitbucket.org/<workspace>/<repo>/pull-requests/12`) become cards with title, state and author (ADR 0019). Each server uses its own OAuth consumer:

1. On Bitbucket, go to **Workspace settings → OAuth consumers → Add consumer**.
2. **Callback URL**: `https://wiki.company.com/api/integrations/bitbucket/callback`.
3. **Permissions**: **Account → Read** and **Pull requests → Read** (which includes repository read). To [publish to Git](#publish-to-git), also check **Repositories → Write** and **Pull requests → Write**; if the workspace was already connected, connect it again after the change.
4. Save it and copy the **Key** and **Secret** to `BITBUCKET_CLIENT_ID` and `BITBUCKET_CLIENT_SECRET` in `.env`.

Then a workspace admin connects it in the **Integrations** tab. Tramaki reads PRs with the access of the account that authorized it and stores the refresh token encrypted, like Jira.

### External notices

A workspace admin can send publication notices to a Slack, Discord or Teams channel, or to their own URL (ADR 0042), under **Integrations → External notices**. There is nothing to set up on the server besides outbound internet access (port 443).

- **Slack**: create an app at [api.slack.com/apps](https://api.slack.com/apps), turn on **Incoming Webhooks** and copy the channel address.
- **Discord**: **Edit channel → Integrations → Webhooks → Copy URL**.
- **Teams**: on the channel, open **Workflows** and pick the template that posts to a channel when a webhook is received.
- **Your own URL**: receives a JSON `POST` with the `webhook-id`, `webhook-timestamp` and `webhook-signature` headers of the [Standard Webhooks](https://www.standardwebhooks.com/) format. The signing key is shown once, on creation.

The server only calls https addresses on the internet. To use something on your own network (e.g. n8n on the same server), set `WEBHOOK_PRIVATE_NETWORK=true` in `.env`. Workspace admins can then make the server call internal addresses: only turn it on if you trust them.

### Administration

With your email in `ADMIN_EMAILS` (several, separated by commas), the account menu gains **Administration** (`/admin`): the server's users (block, end sessions, give admin access to someone else) the list of workspaces, the server status, the audit log and the rules: open or **invitation-only** sign-up and who can create workspaces. Workspace content is not shown there: you must be a member to read it.

Without SMTP, emails are not confirmed, and the access goes to whichever account has that email. Create your account **before** sharing the address.

**Administration → Appearance** holds the installation brand (ADR 0044): the product name, the logo (with an optional version for the light theme), the icon and the colors of the dark and light themes: three base colors that generate the shades, or any single color of a theme. While you edit, the whole app shows a preview, and the screen warns about color pairs with low contrast. It applies to everyone right away: on the sign-in screen, the installed app, emails and notices. The footer keeps "Made with Tramaki" and the link to the source code, as the AGPL license requires. An app already installed on a phone may take a while to pick up the new name and icon; on some devices, only after reinstalling.

### Email (SMTP)

With `SMTP_HOST` and `SMTP_FROM` (plus user and password if your server needs them), Tramaki sends invitations, email confirmation and password resets. Without SMTP everything works, but there is no email confirmation or "forgot password".

After changing `.env`, apply it with `docker compose up -d` (add `-f compose.caddy.yaml` if you use option A).

### AI agents (MCP)

With HTTPS, the MCP server is already on at `https://wiki.company.com/mcp`. How to connect Claude Code, ChatGPT, Cursor and Kiro: [mcp.en.md](mcp.en.md).

## 7. Backup

All content lives in Postgres, including images and attachments (up to 20 MB each). The `backup` container saves the database once a day to `./backups`, **tests the restore** in a temporary database and keeps the 7 newest. The result shows up in **Administration → Server** ([ADR 0035](adr/0035-backup-automatico.md), in Portuguese).

| Variable         | What it does                                                       |
| ---------------- | ------------------------------------------------------------------ |
| `BACKUP_TIME`    | Time of day (default `03:00`), in the `TZ` time zone (default UTC) |
| `BACKUP_KEEP`    | How many to keep (default `7`)                                     |
| `BACKUP_DIR`     | Folder on the server (default `./backups`)                         |
| `BACKUP_ENABLED` | `false` turns it off, if you already have another routine          |

Create the folder before starting (`mkdir -p backups`). If Docker creates it, it will belong to root.

**Keep a copy off the server.** On the same disk, the backup is lost along with it: point `BACKUP_DIR` to another disk or sync the folder. Keep a safe copy of `.env` too.

To back up right now, with the same test:

```sh
docker compose exec backup sh /backup.sh now
```

### Restore

```sh
docker compose stop server collab backup
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < backups/tramaki-auto-YYYYMMDD-HHMMSSZ.dump
docker compose start server collab backup
```

## 8. Update

1. Take a backup (section 7).
2. Change `TRAMAKI_VERSION` in `.env` (e.g. `1.1.0`). If you use `1.0` or `latest`, there's nothing to change.
3. Pull and start:

```sh
docker compose pull
docker compose up -d
```

The server applies database migrations on startup. Read the release notes before a major version jump (e.g. 1.x → 2.x).

The compose Postgres uses the `ghcr.io/shyland-dev/tramaki-postgres` image: the official `postgres:19-alpine` with the pgvector extension (semantic search). If you were on `postgres:19-alpine`, only the image changes; the data volume stays the same.

### Rolling back

Migrations are not reverted. To go back, restore the backup taken before the update (section 7) and set the previous version in `TRAMAKI_VERSION`.

## 9. Build from source

For an unreleased version or your own changes:

```sh
docker compose -f compose.yaml -f compose.build.yaml up -d --build
```

Under the AGPL-3.0, anyone offering a modified Tramaki as a service must publish the source code.
