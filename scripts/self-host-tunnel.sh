#!/usr/bin/env bash
# Self-host do Tramaki sem domínio e sem email (issue #141).
# Sobe o app com Docker e dá a ele um endereço HTTPS público por um "quick tunnel" da Cloudflare
# (https://<aleatório>.trycloudflare.com), sem conta na Cloudflare e sem abrir portas no roteador.
# Pode rodar de novo quantas vezes quiser: os segredos e os dados são preservados.
#
# Uso (na raiz do repo; Linux, macOS, WSL ou Git Bash no Windows):
#   bash scripts/self-host-tunnel.sh            # = start: sobe tudo; se já estiver rodando, mostra um menu
#   bash scripts/self-host-tunnel.sh start --yes  # sem perguntas, com os padrões
#   bash scripts/self-host-tunnel.sh update     # atualiza para outra versão (pergunta se faz backup)
#   bash scripts/self-host-tunnel.sh update --no-backup  # atualiza sem backup do banco
#   bash scripts/self-host-tunnel.sh status     # containers e URL atual
#   bash scripts/self-host-tunnel.sh url        # só a URL atual
#   bash scripts/self-host-tunnel.sh stop       # para tudo (os dados ficam no volume do Postgres)
#
# Nunca imprime senhas nem segredos.
set -euo pipefail

readonly REPO=shyland-dev/tramaki
readonly ENV_FILE=.env
readonly COMPOSE_FILES=(compose.yaml compose.tunnel.yaml)
readonly URL_PATTERN='https://[a-z0-9-]+\.trycloudflare\.com'

ASSUME_YES=false
BUILD=false
NO_BACKUP=false

# ---- Saída ----

if [[ -t 1 ]]; then
  bold=$'\e[1m' dim=$'\e[2m' green=$'\e[32m' yellow=$'\e[33m' red=$'\e[31m' reset=$'\e[0m'
else
  bold='' dim='' green='' yellow='' red='' reset=''
fi

step() { printf '\n%s==>%s %s%s%s\n' "$green" "$reset" "$bold" "$*" "$reset"; }
info() { printf '    %s\n' "$*"; }
warn() { printf '%s[aviso]%s %s\n' "$yellow" "$reset" "$*" >&2; }
die() {
  printf '%s[erro]%s %s\n' "$red" "$reset" "$*" >&2
  exit 1
}

# Pergunta com valor padrão. Com --yes (ou sem terminal), usa o padrão.
ask() {
  local prompt=$1 default=${2:-} answer
  if $ASSUME_YES || [[ ! -t 0 ]]; then
    printf '%s\n' "$default"
    return
  fi
  read -r -p "    $prompt ${dim}[$default]${reset}: " answer
  printf '%s\n' "${answer:-$default}"
}

confirm() {
  local prompt=$1 answer
  if $ASSUME_YES || [[ ! -t 0 ]]; then return 0; fi
  read -r -p "    $prompt ${dim}[S/n]${reset}: " answer
  [[ -z $answer || $answer =~ ^[sSyY] ]]
}

# ---- .env ----

get_env() {
  [[ -f $ENV_FILE ]] || return 0
  grep -E "^$1=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- || true
}

# Troca a linha KEY=... (ou acrescenta no fim) sem mexer no resto do arquivo.
set_env() {
  local key=$1 value=$2 tmp
  tmp=$(mktemp "$ENV_FILE.XXXXXX")
  if [[ -f $ENV_FILE ]]; then
    awk -v k="$key" -v v="$value" '
      BEGIN { done = 0 }
      index($0, k "=") == 1 { if (!done) print k "=" v; done = 1; next }
      { print }
      END { if (!done) print k "=" v }
    ' "$ENV_FILE" >"$tmp"
  else
    printf '%s=%s\n' "$key" "$value" >"$tmp"
  fi
  chmod 600 "$tmp"
  mv "$tmp" "$ENV_FILE"
}

rand_hex() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$1"
  else
    od -An -tx1 -N"$1" /dev/urandom | tr -d ' \n'
  fi
}

# Gera o segredo só se ainda não existe: trocar POSTGRES_PASSWORD ou BETTER_AUTH_SECRET depois da
# primeira subida quebra o banco ou as sessões.
ensure_secret() {
  local key=$1 bytes=$2
  if [[ -z $(get_env "$key") ]]; then
    set_env "$key" "$(rand_hex "$bytes")"
    info "$key gerado."
  else
    info "$key mantido."
  fi
}

# ---- Docker e rede ----

compose() {
  local args=() file
  for file in "${COMPOSE_FILES[@]}"; do args+=(-f "$file"); done
  $BUILD && args+=(-f compose.build.yaml)
  docker compose "${args[@]}" "$@"
}

http_ok() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsS -o /dev/null --max-time 5 "$1" 2>/dev/null
  else
    wget -q -O /dev/null -T 5 "$1" 2>/dev/null
  fi
}

http_get() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL --max-time 10 "$1" 2>/dev/null
  else
    wget -q -O - -T 10 "$1" 2>/dev/null
  fi
}

# Só o código HTTP; vazio ou 000 quando não há resposta (DNS, rede, tempo esgotado).
http_status() {
  if command -v curl >/dev/null 2>&1; then
    curl -sS -o /dev/null --max-time 5 -w '%{http_code}' "$1" 2>/dev/null || true
  else
    wget -q -S -O /dev/null -T 5 -t 1 "$1" 2>&1 | awk '/HTTP\//{ code = $2 } END { print code }' || true
  fi
}

port_in_use() {
  local port=$1
  if command -v ss >/dev/null 2>&1; then
    [[ -n $(ss -ltnH "sport = :$port" 2>/dev/null) ]]
  elif command -v lsof >/dev/null 2>&1; then
    lsof -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1
  else
    (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null
  fi
}

running() { [[ -n $(compose ps --status running -q "$1" 2>/dev/null) ]]; }

# Última URL que o cloudflared anunciou no log (a de agora, mesmo depois de reiniciar).
tunnel_url() {
  compose logs --no-color tunnel 2>/dev/null | grep -Eo "$URL_PATTERN" | tail -n 1 || true
}

# O container pode seguir rodando com um endereço que a Cloudflare já descartou (ex.: o PC dormiu ou
# ficou sem rede). Qualquer resposta serve, até o 502 com o app parado, menos o 530, que é o da
# Cloudflare para um tunnel que não existe mais. Uso: tunnel_alive <url> [tentativas]
tunnel_alive() {
  local url=$1 attempts=${2:-1} code i
  for ((i = 1; i <= attempts; i++)); do
    code=$(http_status "$url/api/health")
    [[ $code =~ ^[1-5][0-9][0-9]$ && $code != 530 ]] && return 0
    ((i < attempts)) && sleep 3
  done
  return 1
}

CHECKED=false
PUBLIC_OK=true

check_requirements() {
  # O menu chama outros comandos (update, stop, status): confere uma vez só.
  $CHECKED && return 0
  CHECKED=true
  step "Conferindo os requisitos"
  [[ -f compose.yaml && -f compose.tunnel.yaml ]] ||
    die "Rode na raiz do repo do Tramaki (onde ficam compose.yaml e compose.tunnel.yaml)."
  command -v docker >/dev/null 2>&1 ||
    die "Docker não encontrado. Instale o Docker (Linux) ou o Docker Desktop (Windows/macOS)."
  docker info >/dev/null 2>&1 ||
    die "O Docker não respondeu. Ele está aberto? No Linux, seu usuário está no grupo docker?"
  docker compose version >/dev/null 2>&1 || die "Falta o plugin Compose (docker compose)."
  command -v curl >/dev/null 2>&1 || command -v wget >/dev/null 2>&1 ||
    die "Instale o curl ou o wget."
  info "Docker $(docker version --format '{{.Server.Version}}' 2>/dev/null) e $(docker compose version --short 2>/dev/null | sed 's/^/Compose /')."
}

# ---- Etapas do start ----

explain() {
  cat <<EOF

${bold}Tramaki: self-host com Cloudflare Tunnel (sem domínio e sem email)${reset}

  Este script vai:
    1. criar ou atualizar o .env (os segredos que já existem ficam como estão);
    2. abrir um quick tunnel da Cloudflare e descobrir o endereço público;
    3. subir o Tramaki (Postgres, server, collab e web) com esse endereço.

  ${yellow}Antes de seguir, saiba que:${reset}
    - quem tiver o endereço consegue ${bold}criar uma conta${reset} (sem convite não vê seus workspaces);
    - sem email não há confirmação de cadastro nem "esqueci a senha": guarde a sua senha;
    - convites funcionam copiando o link na tela de Membros;
    - o endereço ${bold}muda${reset} quando o tunnel reinicia (ex.: depois de reiniciar o PC). Basta rodar o
      script de novo, que ele acerta tudo;
    - o quick tunnel é gratuito e serve para testes e uso pessoal, sem garantia de disponibilidade.
EOF
  confirm "Continuar?" || die "Cancelado."
}

# As 10 versões mais novas, pelo número: o GitHub põe em ordem alfabética as do mesmo dia (rc.9 antes da
# rc.11). O "~" faz a 0.2.0-rc.1 ficar abaixo da 0.2.0.
newest_versions() { sed 's/-/~/' | sort -rV | sed -n '1,10p' | sed 's/~/-/'; }

# Uso: choose_version [update]. No update, o padrão é a release mais recente, e não a versão atual.
choose_version() {
  step "Versão do Tramaki"
  local mode=${1:-} current releases default choice i=1
  current=$(get_env TRAMAKI_VERSION)
  releases=$(http_get "https://api.github.com/repos/$REPO/releases?per_page=100" |
    grep -Eo '"tag_name": *"v[^"]+"' | sed -E 's/.*"v([^"]+)"/\1/' | newest_versions || true)

  if [[ $mode == update && -n $releases ]]; then
    default=$(head -n 1 <<<"$releases")
    info "Rodando agora: ${bold}$(current_version_label)${reset}."
  elif [[ -n $current && $current != latest && $current != local ]]; then
    default=$current
  elif [[ -n $releases ]]; then
    default=$(head -n 1 <<<"$releases")
  else
    default=build
  fi
  [[ $mode != update && $(get_env TRAMAKI_BUILD) == true ]] && default=build

  if [[ -n $releases ]]; then
    info "Imagens prontas no GHCR (mais recente primeiro):"
    while read -r version; do
      info "  $i) $version"
      i=$((i + 1))
    done <<<"$releases"
  else
    warn "Não consegui listar as releases no GitHub. Digite a versão ou 'build'."
  fi
  info "  build) compilar a partir do código desta pasta (mais lento, para versões sem release)"

  choice=$(ask "Versão (número da lista, versão ou build)" "$default")
  if [[ $choice =~ ^[0-9]+$ && -n $releases ]] && ((choice >= 1)) &&
    ((choice <= $(wc -l <<<"$releases"))); then
    choice=$(sed -n "${choice}p" <<<"$releases")
  fi
  choice=${choice#v}

  if [[ $choice == build ]]; then
    BUILD=true
    set_env TRAMAKI_BUILD true
    set_env TRAMAKI_VERSION local
    info "Vou compilar as imagens a partir do código."
  else
    set_env TRAMAKI_BUILD false
    set_env TRAMAKI_VERSION "$choice"
    info "Imagens da versão $choice."
  fi
  # Assim "docker compose ps/logs/down" já incluem o tunnel (e o build), sem precisar de -f.
  set_env COMPOSE_PATH_SEPARATOR :
  if $BUILD; then
    set_env COMPOSE_FILE compose.yaml:compose.tunnel.yaml:compose.build.yaml
  else
    set_env COMPOSE_FILE compose.yaml:compose.tunnel.yaml
  fi
}

choose_port() {
  step "Porta local"
  local current port
  current=$(get_env WEB_PORT)
  # Rodando de novo: a porta do próprio Tramaki aparece ocupada, e tudo bem.
  if [[ -n $current ]] && running web; then
    info "O Tramaki já usa a porta $current: mantida."
    return
  fi
  port=${current:-8080}
  [[ $port == 4200 ]] && port=8080 # 4200 é a porta do dev no .env.example
  while port_in_use "$port"; do port=$((port + 1)); done
  while true; do
    port=$(ask "Porta do app nesta máquina (só local; o acesso de fora é pelo tunnel)" "$port")
    if [[ ! $port =~ ^[0-9]+$ ]] || ((port < 1 || port > 65535)); then
      warn "Porta inválida: $port."
    elif port_in_use "$port"; then
      warn "A porta $port está em uso. Escolha outra."
    else
      break
    fi
    # Sem terminal (ou com --yes) não dá para perguntar de novo.
    if $ASSUME_YES || [[ ! -t 0 ]]; then die "Não consegui usar a porta $port."; fi
  done
  set_env WEB_PORT "$port"
  info "Porta $port."
}

prepare_env() {
  step "Configurando o .env"
  if [[ -f $ENV_FILE ]]; then
    local backup
    backup="$ENV_FILE.bak-$(date +%Y%m%d-%H%M%S)"
    cp -p "$ENV_FILE" "$backup"
    chmod 600 "$backup"
    info "Backup do .env atual em $backup."
  else
    : >"$ENV_FILE"
    chmod 600 "$ENV_FILE"
    info ".env criado."
  fi
  ensure_secret POSTGRES_PASSWORD 24
  ensure_secret BETTER_AUTH_SECRET 32
  ensure_secret COLLAB_SECRET 32
  # Pergunta uma vez só: a linha fica no .env mesmo vazia.
  if ! grep -q '^ADMIN_EMAILS=' "$ENV_FILE"; then
    set_env ADMIN_EMAILS "$(ask "Email de quem administra a instalação (opcional, abre o /admin)" "")"
    if [[ -n $(get_env ADMIN_EMAILS) ]]; then
      info "Crie a conta com esse email antes de divulgar o endereço: sem SMTP, ele não é confirmado."
    fi
  fi
  # Só o tunnel acessa o app: a porta fica presa a esta máquina, nunca aberta na rede.
  set_env WEB_BIND 127.0.0.1
}

start_tunnel() {
  step "Abrindo o tunnel da Cloudflare"
  local url='' waited=0
  if running tunnel; then
    url=$(tunnel_url)
    if [[ -n $url ]] && tunnel_alive "$url" 3; then
      info "Tunnel já aberto: reaproveitando o endereço."
    elif [[ -n $url ]]; then
      warn "O endereço $url não responde mais: abrindo outro."
      url=''
    fi
  fi
  if [[ -z $url ]]; then
    compose up -d --force-recreate tunnel >/dev/null
    info "Esperando a Cloudflare criar o endereço..."
    while [[ -z $url ]]; do
      ((waited >= 90)) && die "O tunnel não anunciou um endereço em 90 s. Veja: docker compose logs tunnel"
      sleep 3
      waited=$((waited + 3))
      url=$(tunnel_url)
    done
  fi
  set_env PUBLIC_URL "$url"
  TUNNEL_URL=$url
  info "Endereço público: ${bold}$url${reset}"
}

start_app() {
  step "Subindo o Tramaki"
  # Antes do Docker: criada por ele, a pasta dos backups automáticos seria do root.
  local backups
  backups=$(get_env BACKUP_DIR)
  mkdir -p "${backups:-backups}"
  if $BUILD; then
    info "Compilando as imagens (pode levar alguns minutos na primeira vez)..."
    compose up -d --build
  else
    info "Baixando as imagens e subindo os containers..."
    compose --progress quiet pull postgres server collab web
    compose up -d
  fi
}

wait_healthy() {
  step "Conferindo se está no ar"
  local port waited=0 local_ok=false
  PUBLIC_OK=true
  port=$(get_env WEB_PORT)
  while ((waited < 180)); do
    if http_ok "http://127.0.0.1:$port/api/health"; then
      local_ok=true
      # O DNS do trycloudflare.com pode levar alguns segundos para propagar.
      http_ok "$TUNNEL_URL/api/health" && return 0
    fi
    sleep 5
    waited=$((waited + 5))
  done
  if $local_ok; then
    PUBLIC_OK=false
  else
    die "O app não respondeu em 3 minutos. Veja: docker compose ps e docker compose logs server"
  fi
}

summary() {
  local dir
  # No Git Bash, o caminho do Windows (C:/Users/...), que também vale no CMD e no PowerShell.
  dir=$(pwd -W 2>/dev/null || pwd)
  if $PUBLIC_OK; then
    printf '\n%sPronto!%s Abra: %s\n' "$green$bold" "$reset" "$bold$TUNNEL_URL$reset"
  else
    printf '\n'
    warn "O app está no ar nesta máquina, mas o endereço público ainda não respondeu:"
    warn "  $TUNNEL_URL"
    warn "Espere um minuto e tente abrir. Se não abrir, rode este script de novo: ele cria outro endereço."
    warn "Se continuar, a rede pode estar bloqueando o tunnel. Veja: docker compose logs tunnel"
  fi
  cat <<EOF

  1. Crie sua conta (a primeira pessoa cria o workspace e vira dona dele).
  2. Para chamar alguém: Membros > Convidar > copie o link e mande por fora.
  3. Agentes de IA (MCP): aba Agentes, com o endereço $TUNNEL_URL/mcp.

  Comandos úteis (antes, entre na pasta: cd "$dir"):
    bash scripts/self-host-tunnel.sh status   # containers e endereço atual
    bash scripts/self-host-tunnel.sh stop     # para tudo; os dados ficam guardados
    bash scripts/self-host-tunnel.sh          # sobe de novo (o endereço pode mudar)
    docker compose logs -f server             # logs do server

  ${dim}O endereço local http://127.0.0.1:$(get_env WEB_PORT) abre o app, mas o login só funciona pelo endereço público.${reset}
EOF
}

# ---- Já rodando: menu, atualização e backup ----

load_build_flag() { if [[ $(get_env TRAMAKI_BUILD) == true ]]; then BUILD=true; fi; }

current_version_label() {
  if [[ $(get_env TRAMAKI_BUILD) == true ]]; then
    printf 'build do código desta pasta'
  else
    printf '%s' "$(get_env TRAMAKI_VERSION)"
  fi
}

app_running() { running server || running web; }

# Backup do banco antes de atualizar (pg_dump em formato custom, restaurável com pg_restore).
# Devolve 1 se o dump falhar.
backup_database() {
  if ! running postgres; then
    warn "O Postgres não está rodando: sem backup."
    return 0
  fi
  local dir=backups file
  mkdir -p "$dir"
  # A pasta pode ser do root, se foi o Docker que a criou.
  chmod 700 "$dir" 2>/dev/null || true
  file="$dir/tramaki-$(date +%Y%m%d-%H%M%S).dump"
  info "Salvando o banco em $file..."
  # shellcheck disable=SC2016 # as variáveis são do container do Postgres
  if compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' >"$file"; then
    chmod 600 "$file"
    info "Backup pronto ($(du -h "$file" | cut -f1)). Para restaurar, veja \"Restaurar\" no docs/self-host.md."
  else
    rm -f "$file"
    return 1
  fi
}

# O backup é recomendado, mas quem atualiza decide. Sem perguntas (--yes ou sem terminal), faz o
# backup, e só o --no-backup dispensa.
offer_backup() {
  if $NO_BACKUP; then
    warn "Atualizando sem backup do banco (--no-backup)."
    return 0
  fi
  app_running || return 0
  step "Backup do banco"
  info "Uma versão nova pode mudar o banco, e isso não é desfeito: sem backup, não dá para voltar de versão."
  info "1) Fazer backup e atualizar (recomendado)"
  info "2) Atualizar sem backup"
  info "3) Cancelar"
  local choice
  choice=$(ask "Escolha" 1)
  case $choice in
    1)
      backup_database && return 0
      warn "O backup falhou."
      if ! $ASSUME_YES && [[ -t 0 ]]; then
        choice=$(ask "Atualizar mesmo assim, sem backup? (s/n)" n)
        [[ $choice =~ ^[sSyY] ]] && return 0
      fi
      die "Nada foi atualizado."
      ;;
    2) warn "Atualizando sem backup do banco." ;;
    3)
      info "Nada mudou."
      exit 0
      ;;
    *) die "Opção inválida: $choice" ;;
  esac
}

# Leva os arquivos do repo (compose, script, docs) para a tag da versão escolhida.
checkout_release() {
  local version=$1 tag="v$1"
  if [[ ! -d .git ]] || ! command -v git >/dev/null 2>&1; then return 0; fi
  # --force: uma pré-release pode ser refeita com a mesma tag, e sem isso o fetch recusa a tag nova.
  if ! git fetch --quiet --tags --force origin 2>/dev/null; then
    warn "Não consegui buscar as tags no GitHub: os arquivos do repo ficam como estão."
    return 0
  fi
  git rev-parse -q --verify "refs/tags/$tag" >/dev/null || return 0
  # Já nos arquivos desta versão (conferido depois do fetch, porque a tag pode ter mudado).
  if [[ $(git rev-parse HEAD) == "$(git rev-parse "$tag^{commit}")" ]]; then return 0; fi
  if [[ -n $(git status --porcelain --untracked-files=no) ]]; then
    warn "Há mudanças nos arquivos do repo: não troquei para a tag $tag. O app atualiza mesmo assim."
    return 0
  fi
  info "Os arquivos do compose e deste script podem ter mudado na $version."
  if confirm "Trocar os arquivos do repo para a tag $tag (recomendado)?"; then
    git -c advice.detachedHead=false checkout --quiet "$tag"
    info "Repo na tag $tag."
  fi
}

cmd_update() {
  check_requirements
  [[ -f $ENV_FILE ]] || die "Nada instalado ainda. Rode: bash scripts/self-host-tunnel.sh"
  load_build_flag
  offer_backup
  BUILD=false
  choose_version update
  if ! $BUILD; then checkout_release "$(get_env TRAMAKI_VERSION)"; fi
  start_tunnel
  start_app
  wait_healthy
  summary
}

running_menu() {
  local url choice
  load_build_flag
  url=$(tunnel_url)
  step "O Tramaki já está rodando"
  info "Versão: ${bold}$(current_version_label)${reset}"
  info "Endereço: ${bold}${url:-tunnel fechado}${reset}"
  if [[ -n $url && $url != "$(get_env PUBLIC_URL)" ]]; then
    warn "O endereço do tunnel mudou e o app ainda usa o antigo: escolha a opção 2."
  elif [[ -n $url ]] && ! tunnel_alive "$url"; then
    warn "Esse endereço não está respondendo: a opção 2 confere e abre outro, se for preciso."
  fi
  printf '\n'
  info "1) Atualizar para outra versão (com ou sem backup do banco)"
  info "2) Conferir e acertar o endereço (sobe o que estiver parado)"
  info "3) Desligar (os dados ficam guardados)"
  info "4) Ver o status"
  info "5) Sair"
  # Com --yes ou sem terminal: acerta o endereço, como antes.
  choice=$(ask "Escolha" 2)
  case $choice in
    1) cmd_update ;;
    2)
      start_tunnel
      start_app
      wait_healthy
      summary
      ;;
    3) cmd_stop ;;
    4) cmd_status ;;
    5) info "Nada mudou." ;;
    *) die "Opção inválida: $choice" ;;
  esac
}

cmd_start() {
  check_requirements
  # Já instalado e rodando: oferece atualizar, acertar o endereço ou desligar.
  if [[ -f $ENV_FILE ]] && app_running; then
    running_menu
    return
  fi
  explain
  prepare_env
  choose_version
  choose_port
  start_tunnel
  start_app
  wait_healthy
  summary
}

cmd_status() {
  check_requirements
  load_build_flag
  step "Containers"
  compose ps
  local url
  url=$(tunnel_url)
  step "Endereço"
  if [[ -z $url ]]; then
    info "Tunnel fechado. Suba com: bash scripts/self-host-tunnel.sh"
  elif [[ $url != "$(get_env PUBLIC_URL)" ]]; then
    warn "O tunnel mudou de endereço ($url), mas o PUBLIC_URL está diferente."
    warn "Rode bash scripts/self-host-tunnel.sh para acertar."
  elif ! tunnel_alive "$url"; then
    warn "$url não está respondendo."
    warn "Rode bash scripts/self-host-tunnel.sh para conferir e abrir outro, se for preciso."
  else
    info "$url"
  fi
}

cmd_url() {
  load_build_flag
  local url
  url=$(tunnel_url)
  [[ -n $url ]] || die "Tunnel fechado. Suba com: bash scripts/self-host-tunnel.sh"
  printf '%s\n' "$url"
}

cmd_stop() {
  check_requirements
  load_build_flag
  step "Parando o Tramaki e o tunnel"
  compose down
  info "Parado. Os dados continuam no volume do Postgres; suba de novo com: bash scripts/self-host-tunnel.sh"
}

usage() { sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; }

main() {
  local command=start
  while (($#)); do
    case $1 in
      start | update | status | url | stop) command=$1 ;;
      -y | --yes) ASSUME_YES=true ;;
      --no-backup) NO_BACKUP=true ;;
      -h | --help | help)
        usage
        exit 0
        ;;
      *) die "Opção desconhecida: $1 (veja --help)" ;;
    esac
    shift
  done
  cd "$(dirname "${BASH_SOURCE[0]}")/.."
  "cmd_$command"
}

# "exit" na mesma linha: o update pode trocar este arquivo (git checkout) enquanto ele roda, e o bash
# leria o resto do arquivo novo a partir da posição antiga.
main "$@"; exit $?
