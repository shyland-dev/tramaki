# Self-host do Tramaki

[English](self-host.en.md)

Este guia sobe o Tramaki no seu servidor, no domínio da sua empresa (ex.: `https://wiki.empresa.com`), sem compilar nada: as imagens prontas ficam no GitHub Container Registry (GHCR), para `linux/amd64` e `linux/arm64`. Decisão em [ADR 0011](adr/0011-imagens-do-self-host.md).

## Sem domínio e sem email: Cloudflare Tunnel em um comando

Para testar ou usar sozinho, sem domínio, sem SMTP e sem abrir portas no roteador, use o script interativo. Ele abre um _quick tunnel_ gratuito da Cloudflare (`https://<aleatório>.trycloudflare.com`, sem conta), monta o `.env`, sobe o Tramaki com o endereço certo e confere se está no ar.

Precisa só de Docker com o plugin Compose e de `curl` ou `wget`. Funciona no Linux, no macOS, no WSL e no Git Bash do Windows (com o Docker Desktop aberto).

### Instalar ou atualizar em um comando

Para quem nunca baixou o repositório, o instalador faz tudo: confere o Git e o Docker (e explica como instalar o que faltar), baixa o Tramaki em `~/tramaki` na versão mais recente (ou só busca as versões novas, se já estiver baixado) e abre o script acima. O mesmo comando serve para instalar e para atualizar.

Linux, macOS, WSL ou Git Bash:

```sh
curl -fsSL https://raw.githubusercontent.com/shyland-dev/tramaki/staging/scripts/install.sh | bash
```

Windows, no CMD ou no PowerShell (precisa do [Git for Windows](https://git-scm.com/download/win), que traz o Git Bash):

```bat
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/shyland-dev/tramaki/staging/scripts/install.ps1 | iex"
```

Para baixar em outra pasta, defina `TRAMAKI_DIR` (ex.: `curl ... | TRAMAKI_DIR=/opt/tramaki bash`). Os argumentos depois de `bash -s --` vão para o script (ex.: `curl ... | bash -s -- status`).

### Com o repositório já baixado

```sh
git clone https://github.com/shyland-dev/tramaki.git
cd tramaki
bash scripts/self-host-tunnel.sh          # pergunta versão e porta; Enter aceita o padrão
```

O script:

- gera os segredos no `.env` (com permissão 600) e preserva os que já existem; antes de mudar um `.env` existente, salva um backup em `.env.bak-<data>`;
- pergunta, só na primeira vez, o email de quem administra a instalação (opcional; veja [Administração](#administração));
- deixa você escolher a versão (as releases do GitHub ou `build`, para compilar o código da pasta) e uma porta livre;
- prende a porta a esta máquina (`WEB_BIND=127.0.0.1`): o acesso de fora entra só pelo tunnel;
- grava a URL do tunnel em `PUBLIC_URL`, condição para o login e o MCP funcionarem.

Pelo instalador, o menu é sempre o mais novo, mesmo com uma versão antiga instalada. Rodando de novo com o app no ar, o script mostra a versão e o endereço atuais e oferece um menu: **atualizar** para outra versão, **acertar o endereço**, **desligar** ou ver o status. Antes de atualizar, você escolhe se quer um backup do banco (recomendado: `backups/tramaki-<data>.dump`, fora do Git; para restaurar, veja [Restaurar](#restaurar)) ou seguir sem ele. Sem backup, não dá para [voltar de versão](#voltar-de-versão). Depois, num clone Git sem mudanças locais, leva os arquivos do repo para a tag da versão escolhida.

Outros comandos: `update` (vai direto à atualização; com `--no-backup`, sem backup do banco), `status` (containers e endereço), `url` (só o endereço), `stop` (para tudo e mantém os dados) e `--yes` (sem perguntas; com o app no ar, só acerta o endereço). Depois da primeira vez, `docker compose ps`, `logs` e `down` já incluem o tunnel, sem precisar de `-f`.

Limitações deste modo:

- **O endereço muda** sempre que o tunnel reinicia (ex.: depois de reiniciar o computador). Rode o script de novo, que ele acerta o `PUBLIC_URL`. O `status` avisa quando estão diferentes.
- **O endereço pode parar de responder** com o container ainda rodando (ex.: o computador dormiu ou ficou sem rede). O script testa o endereço e abre outro se for preciso. O login só funciona pelo endereço público: em `localhost`, o server recusa com `Invalid origin`.
- **O app instalado (PWA) é do endereço em que foi instalado.** Quando o endereço muda, o antigo mostra "sem conexão" e a versão velha: instale de novo pelo endereço novo. Os rascunhos feitos offline ficam só no navegador, no endereço antigo.
- **O cadastro é aberto:** quem tiver o endereço consegue criar uma conta. Sem convite, a pessoa não vê os seus workspaces. Em [Administração](#administração) dá para aceitar só convidados.
- **Sem email:** não há confirmação de cadastro nem "esqueci a senha". Para convidar alguém, copie o link em Membros.
- O _quick tunnel_ é gratuito, sem garantia de disponibilidade: serve para testes e uso pessoal. Para uma equipe, siga o guia abaixo com um domínio. Na Cloudflare isso pode ser um _named tunnel_, apontando para `http://127.0.0.1:<WEB_PORT>`.

## 1. Requisitos

- Um servidor Linux com Docker 24+ e o plugin Compose (`docker compose version`).
- 1,5 GB de RAM livre é suficiente para uma equipe pequena (Postgres, server, collab e web). A busca semântica usa ~400 MB desse total; com `SEMANTIC_SEARCH=false`, 1 GB basta.
- Um domínio ou subdomínio que você controla (ex.: `wiki.empresa.com`).
- Para HTTPS com o Caddy: portas 80 e 443 do servidor abertas para a internet.

## 2. Baixar os arquivos

Você não precisa do código-fonte, só dos arquivos do compose. O jeito mais simples é clonar a versão desejada:

```sh
git clone --depth 1 --branch v1.0.0 https://github.com/shyland-dev/tramaki.git
cd tramaki
```

Troque `v1.0.0` pela versão que for usar (lista em _Releases_ no GitHub).

## 3. Configurar o `.env`

```sh
cp .env.example .env
```

Edite o `.env`. O mínimo para o self-host:

| Variável             | O que pôr                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------- |
| `TRAMAKI_VERSION`    | A versão das imagens, ex.: `1.0.0` (ou `1.0` para receber as correções 1.0.x)                     |
| `PUBLIC_URL`         | O endereço final, com `https://` e sem barra no fim: `https://wiki.empresa.com`                   |
| `POSTGRES_PASSWORD`  | Gere com `openssl rand -hex 24`                                                                   |
| `BETTER_AUTH_SECRET` | Gere com `openssl rand -hex 32`                                                                   |
| `COLLAB_SECRET`      | Gere com `openssl rand -hex 32` (diferente do anterior)                                           |
| `ADMIN_EMAILS`       | Opcional: o seu email, para abrir a [Administração](#administração)                               |
| `WEB_PORT`           | Porta do app no servidor. O `.env.example` traz `4200` (a do dev); os exemplos abaixo usam `8080` |

Guarde os segredos com cuidado: sem o `BETTER_AUTH_SECRET` todos precisam entrar de novo, e sem o `POSTGRES_PASSWORD` você não acessa o banco. O `.env` nunca deve ir para um repositório.

## 4. Domínio

No painel de DNS do seu domínio, crie um registro apontando para o servidor:

- `A` `wiki.empresa.com` → IPv4 do servidor (e `AAAA` se tiver IPv6).

Espere o nome resolver (`dig +short wiki.empresa.com`) antes de seguir: o certificado HTTPS depende disso.

## 5. Subir com HTTPS

O Tramaki precisa de HTTPS (cookies de sessão e PWA). Escolha uma das opções.

### Opção A: sem proxy no servidor (Caddy incluso)

O `compose.caddy.yaml` adiciona o [Caddy](https://caddyserver.com), que emite e renova o certificado do Let's Encrypt sozinho. No `.env`:

```sh
TRAMAKI_DOMAIN=wiki.empresa.com
```

E suba:

```sh
docker compose -f compose.yaml -f compose.caddy.yaml up -d
```

### Opção B: você já tem um proxy reverso

Suba só o Tramaki e aponte o proxy para a porta do web. Com o proxy no mesmo servidor, use `WEB_BIND=127.0.0.1` no `.env`, para a porta não ficar exposta na rede.

```sh
docker compose up -d
```

Exemplo com o Caddy instalado no servidor (`/etc/caddy/Caddyfile`):

```caddy
wiki.empresa.com {
	reverse_proxy 127.0.0.1:8080
}
```

Exemplo com nginx (o certificado fica por sua conta, ex.: certbot). O `/collab` usa WebSocket:

```nginx
server {
  listen 443 ssl;
  server_name wiki.empresa.com;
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

No Traefik, basta um router para o serviço `web` na porta 80 do container; o WebSocket funciona sem config extra.

Se o proxy estiver em outra máquina com IP público, acrescente o IP dele em `TRUSTED_PROXIES` (o padrão já confia nas faixas privadas). Assim o limite de tentativas de login usa o IP real de cada pessoa.

### Conferir

```sh
docker compose ps              # todos "running" ou "healthy"
curl -s https://wiki.empresa.com/api/health
```

Abra `https://wiki.empresa.com`, crie a sua conta e depois o workspace da equipe (quem cria vira dono). Os outros entram por convite.

## 6. Opcionais

### Login com GitHub, Google ou Microsoft

Crie um app OAuth no provedor e preencha `*_CLIENT_ID` e `*_CLIENT_SECRET` no `.env`. A URL de callback de cada um:

```
https://wiki.empresa.com/api/auth/callback/github
https://wiki.empresa.com/api/auth/callback/google
https://wiki.empresa.com/api/auth/callback/microsoft
```

Cada botão só aparece com o par id e segredo preenchido.

### Login único (SSO) da empresa

Admins e o dono cadastram o provedor de identidade da empresa (Okta, Entra ID, Google Workspace, Keycloak...) na aba **Membros** do workspace, por OIDC ou SAML 2.0, sem mexer no `.env`:

1. Escolha o tipo, o domínio do email (ex.: `empresa.com.br`) e o papel de quem entra.
2. OIDC: emissor (URL https), client ID e client secret. SAML: cole o XML de metadados do provedor.
3. Cadastre no provedor a URL que a tela mostra (redirecionamento do OIDC, ou ACS e metadados do SAML).
4. Crie o registro TXT que a tela mostra no DNS do domínio e clique em **Verificar domínio**. Até lá, ninguém entra por esse provedor.

Depois disso, quem usa **Entrar com SSO** com um email do domínio entra no workspace com o papel escolhido. Quem já tem convite pendente fica com o papel do convite. `SSO_ENABLED=false` desliga o SSO.

### Busca semântica

A aba **Busca** e a tool `search_pages` do MCP acham páginas pelo significado ("como peço férias?" acha "Pedido de folga"), em português e inglês. O modelo (paraphrase-multilingual-MiniLM-L12-v2, Apache-2.0) roda no próprio server e já vem na imagem: nenhum texto sai do servidor e não precisa de internet.

- Precisa do pgvector no Postgres. A imagem `ghcr.io/shyland-dev/tramaki-postgres` do compose já traz. Num Postgres seu, instale o pgvector e, se o usuário do Tramaki não for superusuário, rode uma vez `CREATE EXTENSION IF NOT EXISTS vector;` no banco como superusuário antes de atualizar.
- Usa ~400 MB de RAM a mais. `SEMANTIC_SEARCH=false` desliga e não carrega o modelo; a busca por palavras continua.
- Ao subir, o server indexa em segundo plano as páginas que mudaram com ele parado. Depois, cada página é reindexada quando muda.

### Integrações e email pela tela

O GitHub App, o GitLab, o Jira, o Bitbucket e o SMTP descritos abaixo podem ser preenchidos no `.env` ou em [Administração → Integrações](#administração), sem mexer no servidor. Pela tela, os valores ficam criptografados no banco e o que é secreto não volta. Se estiver nos dois, vale o `.env`. O email só passa a valer depois de `docker compose restart server`.

### Integração com o GitHub

Com ela, links de issues e PRs viram cartões com título e estado (ADR 0019). Cada servidor usa o próprio GitHub App:

1. No GitHub, em **Settings → Developer settings → GitHub Apps → New GitHub App** (da sua conta ou da organização).
2. **Callback URL** e **Setup URL**: `https://wiki.empresa.com/api/integrations/github/setup`. Marque **Request user authorization (OAuth) during installation**: é com ela que o Tramaki confere que quem instalou tem acesso à instalação.
3. Desmarque **Webhook → Active** (o Tramaki não usa webhooks).
4. **Permissões de repositório:** **Issues** e **Metadata** em leitura, **Contents** e **Pull requests** em leitura e escrita. A escrita serve para [publicar no Git](#publicar-no-git); se não for usar, deixe **Pull requests** em leitura e **Contents** sem acesso.
5. Crie o app, gere um **client secret** e uma **private key** (.pem) e preencha no `.env`: `GITHUB_APP_ID` (App ID), `GITHUB_APP_SLUG` (o nome na URL `github.com/apps/<slug>`), `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET` e `GITHUB_APP_PRIVATE_KEY` (o conteúdo do .pem; numa linha só, troque as quebras por `\n`).

Depois, um admin do workspace conecta na aba **Integrações**. Sem as cinco variáveis, a integração não aparece.

### Publicar no Git

Cada página aprovada também pode ir, em Markdown, para um repositório (ADR 0032). Com a integração conectada, um admin do workspace escolhe na aba **Integrações → Publicar no Git**: workspace inteiro ou um space, repositório, branch, pasta, organização (um diretório por página ou arquivos `.md`) e se o envio é commit direto ou pull request.

- Se o GitHub App já existia, mude as permissões dele para as da lista acima. O GitHub pede a quem instalou que aceite a mudança; até lá o envio falha com "sem permissão".
- Em branch protegida, use pull request ou libere o app nas regras da branch.

### Integração com o GitLab

Serve só para [publicar no Git](#publicar-no-git), no gitlab.com ou no GitLab da empresa. Cada servidor usa o próprio app OAuth:

1. No GitLab, crie o app em **Preferências → Aplicativos** (de uma conta), nas configurações de um grupo ou, no GitLab próprio, em **Admin → Applications**.
2. **Redirect URI**: `https://wiki.empresa.com/api/integrations/gitlab/callback`. Deixe **Confidential** marcado.
3. **Scopes**: **api**. É o menor escopo do GitLab que cria commits e merge requests pela API, e vale para tudo o que a conta alcança. Por isso, conecte com uma conta só para o Tramaki, com papel **Developer** nos projetos da wiki.
4. Copie o **Application ID** e o **Secret** para `GITLAB_CLIENT_ID` e `GITLAB_CLIENT_SECRET` no `.env`. No GitLab próprio, preencha também `GITLAB_URL` (ex.: `https://gitlab.empresa.com`); o servidor do Tramaki precisa alcançar esse endereço.

Depois, um admin do workspace conecta na aba **Integrações**. O refresh token fica criptografado como o do Jira. Se a branch é protegida e a conta não pode enviar para ela, use merge request.

### Integração com o Jira

Links de issues do Jira Cloud (`<site>.atlassian.net/browse/CHAVE-12`) viram cartões com resumo, status e responsável (ADR 0019). Cada servidor usa o próprio app OAuth da Atlassian:

1. Em [developer.atlassian.com/console/myapps](https://developer.atlassian.com/console/myapps/), crie um app **OAuth 2.0 integration**.
2. Em **Permissions → Jira API**, adicione o escopo **read:jira-work** (só leitura).
3. Em **Authorization → OAuth 2.0 (3LO)**, a **Callback URL** é `https://wiki.empresa.com/api/integrations/jira/callback`.
4. Em **Settings**, copie o **Client ID** e o **Secret** para `JIRA_CLIENT_ID` e `JIRA_CLIENT_SECRET` no `.env`.

Depois, um admin do workspace conecta na aba **Integrações** e escolhe o site na tela da Atlassian. O Tramaki lê as issues com o acesso dessa conta e guarda o refresh token criptografado, com chave derivada do `BETTER_AUTH_SECRET`; se trocar o segredo, reconecte o Jira. Issues de outros sites ficam como links simples.

### Integração com o Bitbucket

Links de PRs do Bitbucket Cloud (`bitbucket.org/<workspace>/<repo>/pull-requests/12`) viram cartões com título, estado e autor (ADR 0019). Cada servidor usa o próprio consumer OAuth:

1. No Bitbucket, em **Configurações do workspace → OAuth consumers → Add consumer**.
2. **Callback URL**: `https://wiki.empresa.com/api/integrations/bitbucket/callback`.
3. **Permissões**: **Account → Read** e **Pull requests → Read** (que inclui a leitura de repositórios). Para [publicar no Git](#publicar-no-git), marque também **Repositories → Write** e **Pull requests → Write**; se o workspace já estava conectado, conecte de novo depois de mudar.
4. Salve e copie a **Key** e o **Secret** para `BITBUCKET_CLIENT_ID` e `BITBUCKET_CLIENT_SECRET` no `.env`.

Depois, um admin do workspace conecta na aba **Integrações**. O Tramaki lê os PRs com o acesso da conta que autorizou e guarda o refresh token criptografado, como no Jira.

### Avisos externos

Um admin do workspace pode mandar avisos de publicação para um canal do Slack, do Discord ou do Teams, ou para uma URL própria (ADR 0042), na aba **Integrações → Avisos externos**. Não há nada para configurar no servidor, só a saída para a internet (porta 443).

- **Slack**: crie um app em [api.slack.com/apps](https://api.slack.com/apps), ligue **Incoming Webhooks** e copie o endereço do canal.
- **Discord**: **Editar canal → Integrações → Webhooks → Copiar URL**.
- **Teams**: no canal, **Fluxos de trabalho**, e escolha o modelo que publica no canal ao receber um webhook.
- **URL própria**: recebe um `POST` em JSON com os cabeçalhos `webhook-id`, `webhook-timestamp` e `webhook-signature` do padrão [Standard Webhooks](https://www.standardwebhooks.com/). A chave da assinatura aparece uma vez, na criação.

O servidor só chama endereços https da internet. Para usar algo da sua rede (ex.: n8n no mesmo servidor), ponha `WEBHOOK_PRIVATE_NETWORK=true` no `.env`. Com isso, admins de workspace podem fazer o servidor chamar endereços internos: ligue só se confia neles.

### Administração

Com o seu email em `ADMIN_EMAILS` (mais de um, separados por vírgula), o menu da conta ganha **Administração** (`/admin`): usuários da instalação (bloquear, encerrar sessões, dar o acesso de admin a outra pessoa) a lista de workspaces, o estado do servidor, a auditoria e as regras: cadastro aberto ou **só por convite** e quem pode criar workspaces. O conteúdo dos workspaces não aparece ali: para ler, é preciso ser membro.

Sem SMTP o email não é confirmado, e o acesso vale para a conta que tiver aquele email. Crie a sua conta **antes** de divulgar o endereço.

Em **Administração → Aparência** fica a marca da instalação (ADR 0044): o nome do produto, o logo (com uma versão opcional para o tema claro), o ícone e as cores dos temas escuro e claro: três cores-base que geram os tons, ou cada cor de um tema. Enquanto edita, o app inteiro mostra a prévia, e a tela avisa os pares de cor com pouco contraste. Vale para todos na hora, na tela de entrada, no app instalado, nos emails e nos avisos. O rodapé continua com "Feito com Tramaki" e o link do código, que a licença AGPL pede. O app já instalado num celular pode levar um tempo para pegar o nome e o ícone novos; em alguns aparelhos, só instalando de novo.

### Email (SMTP)

Com `SMTP_HOST` e `SMTP_FROM` (e usuário e senha, se o servidor pedir), o Tramaki envia convites, confirmação de email e redefinição de senha. Sem SMTP tudo funciona, mas sem confirmação de email nem "esqueci a senha" (ADR 0004).

Depois de mudar o `.env`, aplique com `docker compose up -d` (com o `-f compose.caddy.yaml`, se usar a opção A).

### Agentes de IA (MCP)

Com HTTPS, o servidor MCP já vem ligado em `https://wiki.empresa.com/mcp`. Como conectar Claude Code, ChatGPT, Cursor e Kiro: [mcp.md](mcp.md).

## 7. Backup

Todo o conteúdo fica no Postgres, inclusive as imagens e os anexos (até 20 MB cada). O container `backup` salva o banco uma vez por dia em `./backups`, **testa a restauração** num banco temporário e guarda os 7 mais novos. O resultado aparece em **Administração → Servidor** ([ADR 0035](adr/0035-backup-automatico.md)).

| Variável         | O que faz                                                |
| ---------------- | -------------------------------------------------------- |
| `BACKUP_TIME`    | Horário (padrão `03:00`), no fuso de `TZ` (padrão UTC)   |
| `BACKUP_KEEP`    | Quantos guardar (padrão `7`)                             |
| `BACKUP_DIR`     | Pasta no servidor (padrão `./backups`)                   |
| `BACKUP_ENABLED` | `false` desliga, para quem já tem outra rotina de backup |

Crie a pasta antes de subir (`mkdir -p backups`). Se o Docker a criar, ela será do root.

**Leve uma cópia para fora do servidor.** No mesmo disco, o backup se perde junto com ele: aponte `BACKUP_DIR` para outro disco ou sincronize a pasta. Guarde também o `.env`, em lugar seguro.

Para fazer um backup agora, com o mesmo teste:

```sh
docker compose exec backup sh /backup.sh now
```

### Restaurar

```sh
docker compose stop server collab backup
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < backups/tramaki-auto-AAAAMMDD-HHMMSSZ.dump
docker compose start server collab backup
```

## 8. Atualizar

1. Faça um backup (seção 7).
2. Troque `TRAMAKI_VERSION` no `.env` (ex.: `1.1.0`). Se usa `1.0` ou `latest`, não precisa mudar.
3. Baixe e suba:

```sh
docker compose pull
docker compose up -d
```

O server aplica as migrations do banco ao subir. Leia as notas da release antes de pular de versão principal (ex.: 1.x → 2.x).

O Postgres do compose usa a imagem `ghcr.io/shyland-dev/tramaki-postgres`: o `postgres:19-alpine` oficial com a extensão pgvector (busca semântica). Quem já usava o `postgres:19-alpine` só troca a imagem; o volume de dados continua o mesmo.

### Voltar de versão

Migrations não são desfeitas. Para voltar, restaure o backup feito antes da atualização (seção 7) e ponha a versão anterior em `TRAMAKI_VERSION`.

## 9. Compilar do código

Para uma versão sem release ou com mudanças suas:

```sh
docker compose -f compose.yaml -f compose.build.yaml up -d --build
```

Lembre que, pela AGPL-3.0, quem oferece o Tramaki modificado como serviço precisa publicar o código.
