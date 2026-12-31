# Infra do staging (Raspberry Pi)

Tudo o que muda no Pi para o staging (issues #42 e #69) está aqui: a landing pública em `https://staging.tramaki.com` e o app, só LAN/VPN, em `https://app.staging.tramaki.com`. Está, versionado. A sessão do Claude Code no Pi só executa estes scripts, e só com autorização do Eduardo dada direto nela. Do PC não há SSH para o Pi. O código continua portável: nada daqui é usado pelo self-host (`compose.yaml` na raiz).

| Arquivo                                   | Para quê                                                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `bootstrap.sh`                            | Preparação única do Pi (root): conta de deploy, `.env`, banco, Caddy, DNS local, runner                       |
| `pi/tramaki-staging-deploy.sh`            | Cópia de referência do script do root em uso no Pi. Nenhum deploy instala este arquivo                        |
| `compose.staging.yaml`                    | `server`, `collab`, `web` (`127.0.0.1:8104`) e `landing` (`127.0.0.1:8105`)                                   |
| `env.staging.example`                     | Modelo do `/opt/tramaki-staging/.env`                                                                         |
| `caddy/tramaki-staging.caddy`             | Bloco do Caddy (vai para `/etc/caddy/conf.d/`)                                                                |
| `../.github/workflows/deploy-staging.yml` | Imagens arm64 no GHCR → deploy no Pi → smoke HTTPS, chamado pelo CI no push da `staging` (ou rollback manual) |

## Como fica no Pi

```text
Internet ──443──▶ Caddy (host) ── staging.tramaki.com (pública, X-Robots-Tag noindex)
                                      └─ /* ─▶ 127.0.0.1:8105 (nginx da landing, HTML estático)

LAN / VPN ──443──▶ Caddy (host) ── app.staging.tramaki.com (só 192.168.0.0/24 e 10.8.0.0/24; resto 403)
                                      └─ /* ─▶ 127.0.0.1:8104 (nginx do web)
                                                 ├─ /api/*   ─▶ server:3000
                                                 └─ /collab  ─▶ collab:1234 (WebSocket)

server e collab (rede tramaki-staging_app 172.30.104.0/24 + postgres_default) ─▶ Postgres existente (host "postgres")
```

- Banco: só o database e a role `tramaki_staging` (só LOGIN, dona do database, `CONNECT` revogado de `PUBLIC`) no Postgres que já existe. O `pg_dumpall` diário já cobre. O server aplica as migrations ao subir.
- IP do cliente: o Caddy põe o IP real no `X-Forwarded-For` e o nginx do web acrescenta o do gateway. O server confia em `TRUSTED_PROXIES=127.0.0.1,172.30.104.0/24` e usa o último IP que não é proxy (rate limit do login e do reset por aparelho).
- Containers com sistema de arquivos só leitura, sem capabilities (o nginx do web recebe só `CHOWN`, `SETUID` e `SETGID`), `no-new-privileges`, limite de memória e logs pequenos (`local`, 2 × 2 MB).
- A landing roda numa rede própria (`tramaki-staging_public`, `172.30.105.0/24` fixa, como a do app), sem acesso ao server, ao collab nem ao banco.
- No Pi-hole, `staging.tramaki.com` e `app.staging.tramaki.com` apontam para o IP do Pi na LAN: o tráfego vai direto e o Caddy vê o IP real do aparelho. Na Cloudflare, os dois registros `A` apontam para o IP público da casa, **DNS only**, para o Caddy emitir o certificado por HTTP-01.

## Bootstrap (uma vez, como root)

```bash
# Bash no Pi, numa cópia de infra/ (o Pi não precisa do repo nem de acesso ao GitHub)
sudo bash infra/bootstrap.sh check            # só leitura
sudo bash infra/bootstrap.sh apply all        # account env db caddy dns runner
sudo bash infra/bootstrap.sh rollback caddy   # desfaz uma etapa
```

- Cada etapa é idempotente e roda na ordem fixa `account env db caddy dns runner`; dá para pedir só algumas (`apply caddy dns`).
- O bootstrap **não** instala o script de deploy, o compose do root nem a regra do sudo: num Pi novo, isso é feito à mão, como root, a partir de uma cópia revisada (`pi/tramaki-staging-deploy.sh` e `compose.staging.yaml`), antes do primeiro deploy.
- A conta `tramaki-deploy` fica fora do grupo `docker` (equivale a root), e `/opt/tramaki-staging` é do root.
- O `.env` nasce com a senha do banco, o `BETTER_AUTH_SECRET` e o `COLLAB_SECRET` gerados (nunca exibidos).
- Backups do que já existia (bloco do Caddy, `dns.hosts`) ficam em `/opt/tramaki-staging/backup/` e o `rollback` restaura o último. `account`, `env`, `db` e `runner` são destrutivos de desfazer: o `rollback` só mostra os comandos.
- O Caddy só é recarregado se o `caddy validate` passar; senão o arquivo anterior volta.
- A etapa `runner` pede o token de registro (não aparece na tela) ou o lê da stdin quando não há terminal. Gere no PC, na hora (vale 1 h):

  ```zsh
  # WSL/Zsh no PC
  gh api -X POST repos/shyland-dev/tramaki/actions/runners/registration-token -q .token
  ```

## Deploy (CI/CD, sem depender do PC)

PR `dev` → `staging` com merge → **CI** no push da `staging` → com todos os jobs verdes, o job **Deploy staging** chama `deploy-staging.yml` (workflow reutilizável, chamado no mesmo run do CI; não usa `workflow_run`, que depende do arquivo na branch padrão):

1. **Imagens** (runners do GitHub): build `linux/arm64` de `server`, `collab`, `web` e `landing` (com `SITE_URL=https://staging.tramaki.com`) e push para o GHCR (`ghcr.io/shyland-dev/tramaki-*`), só com a tag do SHA.
2. **Deploy no Pi** (runner `pi-tramaki-staging`, conta `tramaki-deploy`, com sudo só para este script): `/usr/local/sbin/tramaki-staging-deploy`, do root, faz login no GHCR com o token do próprio job (sai no fim; nada fixo no Pi) e o deploy (pull, `up --wait`, checagem do app, de `/api/health`, de `/api/auth-config` e das duas páginas da landing). Se a versão nova não ficar saudável, volta sozinho para a última (`/opt/tramaki-staging/deployed-tag`).
3. **Smoke HTTPS** (runners do GitHub): de fora da LAN/VPN e com certificado válido, `staging.tramaki.com` (e `/en/`) responde 200 e `app.staging.tramaki.com` responde 403.

**Compose e script do Pi:** o deploy usa `/etc/tramaki-staging/compose.yaml`, cópia do `compose.staging.yaml` que pertence ao root. Mudar o arquivo no repo **não** muda o Pi: a cópia precisa ser atualizada pela sessão do Pi, com autorização do Eduardo, antes do deploy que depende dela. O mesmo vale para o script, cuja cópia em `pi/` serve só para revisão (confira com `sha256sum`). Se um deploy falhar, os logs dos containers ficam em `/var/log/tramaki-staging-deploy/`, só para o root, porque o log do Actions é público. O job não faz checkout, então o runner não executa código do repo.

**Email:** o token `tramaki-smtp` (ADR 0010) fica no segredo `SMTP_PASSWORD` do Environment `staging` do GitHub. O job de deploy passa o valor ao compose, e ele vale mais que o `.env` do Pi. Se o segredo não existir, o script usa o valor do `.env`, se houver. Sem nenhum dos dois, o staging sobe, mas não envia email.

**Rollback manual:** Actions → Deploy staging → Run workflow (na `staging`) com `image_tag` = SHA completo de uma versão anterior. Sem build: só o deploy da imagem já publicada. Migrations só andam para frente. O botão aparece porque o workflow está na branch padrão do repo, a `staging`. Se a branch padrão mudar para uma sem este arquivo (a `prod` ainda não tem), o botão some, e o rollback passa a ser um PR na `staging` que reverte a mudança.

## Mudança para landing + app (issue #69)

Ordem para não deixar nada fora do ar por muito tempo:

1. **DNS na Cloudflare:** registro `A` `app.staging.tramaki.com` → IP público da casa, **DNS only** (o mesmo do `staging`).
2. **Release `dev` → `staging`:** o deploy sobe o container `landing` em `127.0.0.1:8105`. O smoke falha até o passo 3 (o Caddy ainda manda `staging.tramaki.com` para o app, com 403 de fora).
3. **No Pi (root, com autorização do Eduardo):**
   - no `/opt/tramaki-staging/.env`, trocar `PUBLIC_URL` para `https://app.staging.tramaki.com` (é a origem confiável do Better Auth e a base dos links nos emails);
   - `sudo bash infra/bootstrap.sh apply caddy dns` (o `dns_ready` confere os dois A records; o Pi-hole ganha o nome novo).
4. **Reexecutar o deploy pelo Actions** (no run do CI da `staging`: Re-run all jobs, ou só "Deploy no Pi" e "Smoke HTTPS"). O job recria o server com o `PUBLIC_URL` novo e passa o segredo `SMTP_PASSWORD`; um `docker compose up -d` manual no Pi subiria o server sem ele (o `.env` do Pi não guarda o token) e o staging ficaria sem email. O smoke roda no fim.

Quem já estava logado em `staging.tramaki.com` precisa entrar de novo em `app.staging.tramaki.com` (o cookie é por domínio). Links de convite antigos apontam para o domínio antigo, que agora mostra a landing: basta reenviar o convite.
