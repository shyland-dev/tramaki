#!/usr/bin/env bash
# Bootstrap do staging do Tramaki no Raspberry Pi (issue #42). Idempotente: pode rodar de novo sem efeito colateral.
# Roda como root (sudo), a partir de um clone do repo. Nunca imprime senhas nem tokens.
#
# Uso:
#   sudo bash infra/bootstrap.sh check                 # só leitura: mostra o estado de cada etapa
#   sudo bash infra/bootstrap.sh apply <etapa...|all>  # aplica as etapas pedidas, na ordem abaixo
#   sudo bash infra/bootstrap.sh rollback <etapa>      # desfaz uma etapa (as destrutivas só explicam)
#
# Etapas: account env db caddy dns runner
set -euo pipefail

readonly PROJECT=tramaki-staging
readonly DEPLOY_USER=tramaki-deploy
readonly APP_DIR=/opt/tramaki-staging
readonly ENV_FILE=$APP_DIR/.env
readonly BACKUP_DIR=$APP_DIR/backup
readonly RUNNER_DIR=/home/$DEPLOY_USER/actions-runner
readonly RUNNER_NAME=pi-tramaki-staging
readonly RUNNER_LABEL=pi-tramaki-staging
readonly RUNNER_VERSION=${RUNNER_VERSION:-2.339.0}
readonly REPO_URL=https://github.com/shyland-dev/tramaki
readonly CADDY_TARGET=/etc/caddy/conf.d/tramaki-staging.caddy
readonly CADDY_SOURCE=infra/caddy/tramaki-staging.caddy
readonly PI_IP=${PI_IP:-192.168.0.112}
readonly DOMAINS=(staging.tramaki.com app.staging.tramaki.com)
readonly APP_SUBNET=172.30.104.0/24
readonly PUBLIC_SUBNET=172.30.105.0/24
readonly PORTS=(8104 8105)
readonly PG_ADMIN_USER=${PG_ADMIN_USER:-admin}
readonly DB_NAME=tramaki_staging
readonly DB_USER=tramaki_staging
readonly STEPS=(account env db caddy dns runner)

REPO_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
readonly REPO_DIR
STAMP=$(date +%Y%m%d-%H%M%S)
readonly STAMP

ok() { printf '  [ok]   %s\n' "$*"; }
todo() { printf '  [--]   %s\n' "$*"; }
warn() { printf '  [!!]   %s\n' "$*" >&2; }
die() {
  printf 'ERRO: %s\n' "$*" >&2
  exit 1
}
title() { printf '\n== %s ==\n' "$*"; }

require_root() { [[ $EUID -eq 0 ]] || die "rode com sudo."; }

backup_file() {
  # Cópia datada em $BACKUP_DIR (root, 700); imprime o caminho.
  local src=$1 name=$2
  install -d -m 700 "$BACKUP_DIR"
  local dst="$BACKUP_DIR/$name.$STAMP"
  cp -p "$src" "$dst"
  printf '%s' "$dst"
}

latest_backup() {
  # Nomes controlados pelo script (sem espaços): ls -t basta.
  # shellcheck disable=SC2012
  ls -1t "$BACKUP_DIR/$1".* 2>/dev/null | head -n 1 || true
}

pg_container() {
  if [[ -n ${PG_CONTAINER:-} ]]; then
    printf '%s' "$PG_CONTAINER"
    return
  fi
  # O container da rede postgres_default cuja imagem é do Postgres.
  docker ps --filter network=postgres_default --format '{{.Names}} {{.Image}}' | awk '$2 ~ /^postgres/ {print $1; exit}'
}

pg_query() {
  # Consulta de uma linha como admin, pelo socket local do container (sem senha em argv).
  docker exec -i "$(pg_container)" psql -U "$PG_ADMIN_USER" -d postgres -tAq -v ON_ERROR_STOP=1 -c "$1"
}

# ---------------------------------------------------------------- account
check_account() {
  if id "$DEPLOY_USER" >/dev/null 2>&1; then
    ok "conta $DEPLOY_USER existe (grupos: $(id -nG "$DEPLOY_USER"))"
    local groups
    groups=$(id -nG "$DEPLOY_USER")
    # O grupo docker equivale a root: o deploy passa pelo script do root, liberado por sudo.
    if grep -qw docker <<<"$groups"; then warn "$DEPLOY_USER no grupo docker (não deveria)"; fi
    if grep -qwE 'sudo|wheel' <<<"$groups"; then warn "$DEPLOY_USER com sudo irrestrito (não deveria)"; fi
  else
    todo "conta $DEPLOY_USER não existe"
  fi
}

apply_account() {
  if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
    # Home própria, senha bloqueada, sem SSH e fora do grupo docker (equivale a root). O sudo só para o
    # script de deploy é instalado à parte (infra/README.md).
    useradd -m -s /bin/bash "$DEPLOY_USER"
    passwd -l "$DEPLOY_USER" >/dev/null
  fi
  ok "conta $DEPLOY_USER pronta"
}

rollback_account() {
  cat <<EOF
Destrutivo, não feito automaticamente. Depois de desfazer o runner:
  sudo userdel -r $DEPLOY_USER
EOF
}

# ---------------------------------------------------------------- env
check_env() {
  if [[ -d $APP_DIR ]]; then
    ok "$APP_DIR existe ($(stat -c '%U %a' "$APP_DIR"))"
  else
    todo "$APP_DIR não existe"
  fi
  if [[ -f $ENV_FILE ]]; then
    ok ".env existe ($(stat -c '%U %a' "$ENV_FILE"))"
    if grep -q '^[A-Z_]*=__GERADO__$' "$ENV_FILE"; then warn ".env com valores __GERADO__ pendentes"; fi
  else
    todo ".env não existe"
  fi
}

apply_env() {
  # Do root: a conta do runner não lê os segredos nem altera o que o script de deploy usa.
  install -d -m 750 -o root -g root "$APP_DIR"
  if [[ ! -f $ENV_FILE ]]; then
    # Cada __GERADO__ vira um segredo próprio (hex). Nada é exibido.
    # umask só no subshell: não vaza para as etapas seguintes (runner, unit do systemd).
    (
      umask 077
      sed -e "s/^DB_PASSWORD=__GERADO__$/DB_PASSWORD=$(openssl rand -hex 24)/" \
        -e "s/^BETTER_AUTH_SECRET=__GERADO__$/BETTER_AUTH_SECRET=$(openssl rand -hex 32)/" \
        -e "s/^COLLAB_SECRET=__GERADO__$/COLLAB_SECRET=$(openssl rand -hex 32)/" \
        "$REPO_DIR/infra/env.staging.example" >"$ENV_FILE"
    )
    ok ".env criado com segredos gerados (não exibidos)"
  else
    ok ".env já existe (mantido)"
  fi
  chown root:root "$ENV_FILE"
  chmod 600 "$ENV_FILE"
}

rollback_env() {
  cat <<EOF
Destrutivo (apaga a senha do banco), não feito automaticamente:
  sudo rm -rf $APP_DIR
EOF
}

# ---------------------------------------------------------------- db
check_db() {
  local pg
  pg=$(pg_container)
  if [[ -z $pg ]]; then
    warn "container do Postgres (rede postgres_default) não encontrado"
    return
  fi
  ok "Postgres: $pg"
  if [[ $(pg_query "SELECT count(*) FROM pg_roles WHERE rolname = '$DB_USER'") == 1 ]]; then
    ok "role $DB_USER existe ($(pg_query "SELECT CASE WHEN rolsuper OR rolcreatedb OR rolcreaterole THEN 'com privilégios a mais!' ELSE 'só LOGIN' END FROM pg_roles WHERE rolname = '$DB_USER'"))"
  else
    todo "role $DB_USER não existe"
  fi
  if [[ $(pg_query "SELECT count(*) FROM pg_database WHERE datname = '$DB_NAME'") == 1 ]]; then
    ok "database $DB_NAME existe (dono: $(pg_query "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname = '$DB_NAME'"))"
    [[ $(pg_query "SELECT has_database_privilege('public', '$DB_NAME', 'CONNECT')") == f ]] ||
      warn "CONNECT de PUBLIC não revogado em $DB_NAME"
  else
    todo "database $DB_NAME não existe"
  fi
}

apply_db() {
  [[ -f $ENV_FILE ]] || die "rode a etapa env antes."
  local pg pass
  pg=$(pg_container)
  [[ -n $pg ]] || die "container do Postgres não encontrado (defina PG_CONTAINER)."
  pass=$(sed -n 's/^DB_PASSWORD=//p' "$ENV_FILE")
  [[ $pass =~ ^[0-9a-f]{32,}$ ]] || die "DB_PASSWORD do .env inesperado (esperado hex gerado pelo bootstrap)."
  # SQL pela stdin: a senha não aparece na linha de comando (ps). Mesmo padrão dos outros projetos:
  # role só com LOGIN, dona do database, CONNECT revogado de PUBLIC.
  docker exec -i "$pg" psql -U "$PG_ADMIN_USER" -d postgres -q -v ON_ERROR_STOP=1 -f - <<SQL
\\set app_user '$DB_USER'
\\set app_db '$DB_NAME'
\\set app_pass '$pass'
SELECT format('CREATE ROLE %I LOGIN', :'app_user')
  WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app_user') \\gexec
ALTER ROLE :"app_user" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'app_pass';
SELECT format('CREATE DATABASE %I OWNER %I', :'app_db', :'app_user')
  WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'app_db') \\gexec
REVOKE CONNECT ON DATABASE :"app_db" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"app_db" TO :"app_user";
SQL
  unset pass
  ok "role e database $DB_NAME prontos (backup diário pg_dumpall já cobre)"
}

rollback_db() {
  cat <<EOF
Destrutivo (apaga todos os dados do app), não feito automaticamente. Confira o backup antes:
  docker exec -i $(pg_container) psql -U $PG_ADMIN_USER -d postgres -c 'DROP DATABASE $DB_NAME' -c 'DROP ROLE $DB_USER'
EOF
}

# ---------------------------------------------------------------- caddy
public_a() {
  # Registro A público do domínio, pelo resolvedor da Cloudflare (o Pi-hole responde o IP da LAN).
  dig +short A "$1" @1.1.1.1 2>/dev/null | grep -E '^[0-9]+(\.[0-9]+){3}$' | head -n 1 || true
}

dns_ready() {
  # O HTTP-01 só passa com o A record público (DNS only) apontando para um IP que não é da LAN.
  # Sem isso o Caddy fica falhando no ACME e pode bater no limite de validações do Let's Encrypt.
  local domain ip ready=0
  command -v dig >/dev/null || {
    warn "dig não instalado: confira o A record público à mão antes do apply caddy"
    return 1
  }
  for domain in "${DOMAINS[@]}"; do
    ip=$(public_a "$domain")
    if [[ -z $ip ]]; then
      warn "$domain sem registro A público"
      ready=1
    elif [[ $ip =~ ^(10|127)\. || $ip =~ ^192\.168\. || $ip =~ ^172\.(1[6-9]|2[0-9]|3[01])\. ]]; then
      warn "$domain aponta para IP privado ($ip)"
      ready=1
    else
      ok "$domain → $ip (público)"
    fi
  done
  return "$ready"
}

check_caddy() {
  dns_ready || true
  if [[ -f $CADDY_TARGET ]]; then
    if cmp -s "$CADDY_TARGET" "$REPO_DIR/$CADDY_SOURCE"; then
      ok "$CADDY_TARGET instalado e igual ao do repo"
    else
      todo "$CADDY_TARGET difere do repo (apply caddy atualiza)"
    fi
  else
    todo "$CADDY_TARGET não instalado"
  fi
  grep -q 'import /etc/caddy/conf.d/\*.caddy' /etc/caddy/Caddyfile || warn "Caddyfile não importa conf.d/*.caddy"
  grep -q '(security_headers)' /etc/caddy/Caddyfile || warn "snippet security_headers não encontrado no Caddyfile"
}

apply_caddy() {
  local backup=''
  [[ -n ${SKIP_DNS_CHECK:-} ]] || dns_ready ||
    die "A record público não está pronto; Caddy não alterado (SKIP_DNS_CHECK=1 pula a checagem)."
  if [[ -f $CADDY_TARGET ]]; then
    cmp -s "$CADDY_TARGET" "$REPO_DIR/$CADDY_SOURCE" && {
      ok "Caddy já atualizado"
      return
    }
    backup=$(backup_file "$CADDY_TARGET" tramaki-staging.caddy)
  fi
  install -m 644 -o root -g root "$REPO_DIR/$CADDY_SOURCE" "$CADDY_TARGET"
  if ! caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
    if [[ -n $backup ]]; then cp -p "$backup" "$CADDY_TARGET"; else rm -f "$CADDY_TARGET"; fi
    caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile 2>&1 | tail -n 5 >&2 || true
    die "Caddyfile inválido com o bloco novo; arquivo anterior restaurado, Caddy não recarregado."
  fi
  systemctl reload caddy
  ok "bloco do Caddy instalado e Caddy recarregado"
}

rollback_caddy() {
  local backup
  backup=$(latest_backup tramaki-staging.caddy)
  if [[ -n $backup ]]; then cp -p "$backup" "$CADDY_TARGET"; else rm -f "$CADDY_TARGET"; fi
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
  systemctl reload caddy
  ok "Caddy sem o bloco novo${backup:+ (restaurado de $backup)}"
}

# ---------------------------------------------------------------- dns (Pi-hole)
dns_hosts() { pihole-FTL --config dns.hosts; }

hosts_json() {
  # Lista do dns.hosts em JSON. O Pi-hole v6 imprime "[ ip nome, ip nome ]" (sem aspas); aceita JSON
  # também. Cada entrada é "IP nome" (sem vírgula). Lê o texto da stdin.
  python3 -c '
import json, sys
raw = sys.stdin.read().strip()
try:
    hosts = json.loads(raw)
except ValueError:
    inner = raw.strip("[] \n")
    hosts = [item.strip().strip("\"") for item in inner.split(",") if item.strip()] if inner else []
if not isinstance(hosts, list) or any(not isinstance(h, str) or len(h.split()) < 2 for h in hosts):
    sys.exit("dns.hosts em formato inesperado")
print(json.dumps(hosts, ensure_ascii=False))
'
}

check_dns() {
  local current domain
  current=$(dns_hosts | hosts_json)
  for domain in "${DOMAINS[@]}"; do
    if grep -qF "\"$PI_IP $domain\"" <<<"$current"; then ok "Pi-hole: $domain → $PI_IP"; else todo "Pi-hole sem $domain"; fi
  done
}

apply_dns() {
  local raw current updated
  raw=$(dns_hosts)
  current=$(hosts_json <<<"$raw")
  # O Pi-hole regrava a lista inteira: lê a atual, acrescenta só o que falta e grava de volta.
  # Trava: recusa gravar se a lista nova tiver menos itens que a atual (parse errado apagaria nomes).
  updated=$(TK_HOSTS=$current python3 - "$PI_IP" "${DOMAINS[@]}" <<'PY'
import json, os, sys
ip, domains = sys.argv[1], sys.argv[2:]
hosts = json.loads(os.environ["TK_HOSTS"])
before = len(hosts)
for domain in domains:
    entry = f"{ip} {domain}"
    if entry not in hosts:
        hosts.append(entry)
if len(hosts) < before or (before == 0 and os.environ["TK_HOSTS"].strip() != "[]"):
    sys.exit("lista nova menor que a atual; nada gravado")
print(json.dumps(hosts, ensure_ascii=False))
PY
  )
  if [[ $current == "$updated" ]]; then
    ok "Pi-hole já tem o nome"
    return
  fi
  if [[ -n $raw && $current == '[]' ]]; then
    die "dns.hosts não vazio mas lido como vazio; nada gravado."
  fi
  install -d -m 700 "$BACKUP_DIR"
  printf '%s\n' "$raw" >"$BACKUP_DIR/dns.hosts.$STAMP"
  pihole-FTL --config dns.hosts "$updated" >/dev/null
  # Confere relendo: todos os nomes antigos continuam e os novos entraram.
  TK_OLD=$current TK_NEW=$(dns_hosts | hosts_json) python3 -c '
import json, os, sys
old, new = json.loads(os.environ["TK_OLD"]), json.loads(os.environ["TK_NEW"])
missing = [h for h in old if h not in new]
sys.exit(f"sumiram do dns.hosts: {missing}") if missing else None
' || die "conferência do dns.hosts falhou; restaure com: sudo bash infra/bootstrap.sh rollback dns"
  ok "Pi-hole: nomes adicionados (backup em $BACKUP_DIR/dns.hosts.$STAMP)"
}

rollback_dns() {
  local backup
  backup=$(latest_backup dns.hosts)
  [[ -n $backup ]] || die "sem backup do dns.hosts em $BACKUP_DIR."
  pihole-FTL --config dns.hosts "$(hosts_json <"$backup")" >/dev/null
  ok "dns.hosts restaurado de $backup"
}

# ---------------------------------------------------------------- runner
runner_service() { systemctl list-units --all --plain --no-legend 'actions.runner.*' | awk '{print $1}' | grep -F "$RUNNER_NAME" || true; }

check_runner() {
  local svc
  svc=$(runner_service)
  if [[ -n $svc ]]; then
    ok "runner: $svc ($(systemctl is-active "$svc"))"
  elif [[ -f $RUNNER_DIR/.runner ]]; then
    todo "runner configurado mas sem serviço systemd"
  else
    todo "runner não instalado ($RUNNER_DIR)"
  fi
}

apply_runner() {
  id "$DEPLOY_USER" >/dev/null 2>&1 || die "rode a etapa account antes."
  if [[ -n $(runner_service) ]]; then
    ok "runner já instalado"
    return
  fi
  local tarball="actions-runner-linux-arm64-$RUNNER_VERSION.tar.gz" sha token
  if [[ ! -x $RUNNER_DIR/config.sh ]]; then
    install -d -m 750 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$RUNNER_DIR"
    # O checksum vem das notas da release oficial (marcadores BEGIN/END SHA).
    sha=$(curl -fsSL "https://api.github.com/repos/actions/runner/releases/tags/v$RUNNER_VERSION" |
      grep -o 'BEGIN SHA linux-arm64 -->[0-9a-f]\{64\}' | grep -o '[0-9a-f]\{64\}')
    [[ -n $sha ]] || die "checksum do runner $RUNNER_VERSION não encontrado."
    sudo -u "$DEPLOY_USER" curl -fsSL -o "$RUNNER_DIR/$tarball" \
      "https://github.com/actions/runner/releases/download/v$RUNNER_VERSION/$tarball"
    echo "$sha  $RUNNER_DIR/$tarball" | sha256sum -c --quiet - || die "checksum do runner não confere."
    sudo -u "$DEPLOY_USER" tar -xzf "$RUNNER_DIR/$tarball" -C "$RUNNER_DIR"
    rm -f "$RUNNER_DIR/$tarball"
  fi
  # Token de registro (vale 1 h): gerado no PC com
  #   gh api -X POST repos/shyland-dev/tramaki/actions/runners/registration-token -q .token
  # Com terminal: pergunta sem eco. Sem terminal (sessão do Claude Code no Pi): lê da stdin,
  #   printf '%s' "$TOKEN" | sudo bash infra/bootstrap.sh apply runner
  if [[ -t 0 ]]; then
    read -r -s -p 'Token de registro do runner (não aparece na tela): ' token
    echo
  else
    read -r token || true
  fi
  [[ -n $token ]] || die "token vazio."
  (cd "$RUNNER_DIR" && sudo -u "$DEPLOY_USER" ./config.sh --unattended --url "$REPO_URL" --token "$token" \
    --name "$RUNNER_NAME" --labels "$RUNNER_LABEL" --work _work --replace >/dev/null)
  unset token
  (cd "$RUNNER_DIR" && ./svc.sh install "$DEPLOY_USER" >/dev/null && ./svc.sh start >/dev/null)
  ok "runner $RUNNER_NAME instalado (label $RUNNER_LABEL) e ativo"
}

rollback_runner() {
  cat <<EOF
Para remover o runner (precisa de um token de remoção, gerado no PC com
  gh api -X POST repos/shyland-dev/tramaki/actions/runners/remove-token -q .token):
  cd $RUNNER_DIR && sudo ./svc.sh stop && sudo ./svc.sh uninstall
  sudo -u $DEPLOY_USER ./config.sh remove --token <TOKEN>
EOF
}

# ---------------------------------------------------------------- geral
check_general() {
  title "geral"
  local port
  for port in "${PORTS[@]}"; do
    if [[ -n $(ss -Hltn "sport = :$port") ]]; then
      if grep -q ":$port->" <<<"$(docker ps --filter "label=com.docker.compose.project=$PROJECT" --format '{{.Ports}}')"; then
        ok "porta $port: $PROJECT"
      else
        warn "porta $port em uso por outro serviço"
      fi
    else
      todo "porta $port livre"
    fi
  done
  local subnets
  subnets=$(docker network ls -q | xargs -r docker network inspect --format '{{.Name}} {{range .IPAM.Config}}{{.Subnet}} {{end}}')
  local net subnet
  for net in app public; do
    subnet=$APP_SUBNET
    [[ $net == public ]] && subnet=$PUBLIC_SUBNET
    # Sem grep -q no fim do pipe: com pipefail, a saída antecipada daria falso negativo.
    # shellcheck disable=SC2143
    if [[ -n $(grep -v "^${PROJECT}_${net} " <<<"$subnets" | grep -F "${subnet%.0/24}.") ]]; then
      warn "subnet $subnet já usada por outra rede docker"
    else
      ok "subnet $subnet livre (ou já é a da rede $net)"
    fi
  done
  if docker network inspect postgres_default >/dev/null 2>&1; then
    ok "rede postgres_default existe"
  else
    warn "rede postgres_default não existe"
  fi
}

main() {
  require_root
  local mode=${1:-check}
  shift || true
  case $mode in
    check)
      check_general
      local step
      for step in "${STEPS[@]}"; do
        title "$step"
        "check_$step"
      done
      ;;
    apply)
      [[ $# -gt 0 ]] || die "diga as etapas (${STEPS[*]}) ou all."
      local wanted=("$@") step
      [[ ${wanted[0]} == all ]] && wanted=("${STEPS[@]}")
      for step in "${wanted[@]}"; do
        [[ " ${STEPS[*]} " == *" $step "* ]] || die "etapa desconhecida: $step"
      done
      # Sempre na ordem canônica, mesmo que pedidas fora de ordem.
      for step in "${STEPS[@]}"; do
        [[ " ${wanted[*]} " == *" $step "* ]] || continue
        title "$step"
        "apply_$step"
      done
      ;;
    rollback)
      [[ $# -eq 1 && " ${STEPS[*]} " == *" $1 "* ]] || die "diga uma etapa: ${STEPS[*]}"
      title "rollback $1"
      "rollback_$1"
      ;;
    *) die "modo desconhecido: $mode (check, apply ou rollback)" ;;
  esac
}

main "$@"
