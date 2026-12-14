# Self-host do Tramaki

[English](self-host.en.md)

Este guia sobe o Tramaki no seu servidor, no domínio da sua empresa (ex.: `https://wiki.empresa.com`), sem compilar nada: as imagens prontas ficam no GitHub Container Registry (GHCR), para `linux/amd64` e `linux/arm64`. Decisão em [ADR 0011](adr/0011-imagens-do-self-host.md).

## 1. Requisitos

- Um servidor Linux com Docker 24+ e o plugin Compose (`docker compose version`).
- 1 GB de RAM livre é suficiente para uma equipe pequena (Postgres, server, collab e web).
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

### Email (SMTP)

Com `SMTP_HOST` e `SMTP_FROM` (e usuário e senha, se o servidor pedir), o Tramaki envia convites, confirmação de email e redefinição de senha. Sem SMTP tudo funciona, mas sem confirmação de email nem "esqueci a senha" (ADR 0004).

Depois de mudar o `.env`, aplique com `docker compose up -d` (com o `-f compose.caddy.yaml`, se usar a opção A).

### Agentes de IA (MCP)

Com HTTPS, o servidor MCP já vem ligado em `https://wiki.empresa.com/mcp`. Como conectar Claude Code, ChatGPT, Cursor e Kiro: [mcp.md](mcp.md).

## 7. Backup

Todo o conteúdo fica no Postgres. Faça um dump periódico (ex.: num cron diário) e guarde fora do servidor:

```sh
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > tramaki-$(date +%F).dump
```

Guarde também o `.env`, em lugar seguro.

### Restaurar

```sh
docker compose stop server collab
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < tramaki-AAAA-MM-DD.dump
docker compose start server collab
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

### Voltar de versão

Migrations não são desfeitas. Para voltar, restaure o backup feito antes da atualização (seção 7) e ponha a versão anterior em `TRAMAKI_VERSION`.

## 9. Compilar do código

Para uma versão sem release ou com mudanças suas:

```sh
docker compose -f compose.yaml -f compose.build.yaml up -d --build
```

Lembre que, pela AGPL-3.0, quem oferece o Tramaki modificado como serviço precisa publicar o código.
