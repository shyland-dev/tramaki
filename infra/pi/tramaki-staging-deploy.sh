#!/bin/bash
# Deploy do staging do Tramaki. Única coisa que o runner (tramaki-deploy) pode rodar como root, via sudo.
# Uso: tramaki-staging-deploy <sha completo do commit>
# O compose é do root (/etc/tramaki-staging/compose.yaml) e não vem do repositório, que é público:
# o runner só escolhe a tag das imagens. Mudar o compose é tarefa manual no Pi, com OK do Eduardo.
# Variáveis aceitas (sudoers env_keep): SMTP_PASSWORD (segredo do Environment "staging"; vazio = usa o .env),
# GHCR_TOKEN e GHCR_USER (token do job, só para o pull das imagens privadas; o login fica num diretório
# temporário e some ao sair).
# O server aplica as migrations ao subir. Se a versão nova não ficar saudável, volta para a anterior.
set -euo pipefail
umask 022
cd /

readonly APP_DIR=/opt/tramaki-staging
readonly COMPOSE_FILE=/etc/tramaki-staging/compose.yaml
readonly CURRENT_FILE=$APP_DIR/deployed-tag
readonly WEB_URL=http://127.0.0.1:8104
readonly LANDING_URL=http://127.0.0.1:8105
readonly LOG_DIR=/var/log/tramaki-staging-deploy
export PATH=/usr/sbin:/usr/bin:/sbin:/bin

die() { printf 'ERRO: %s\n' "$*" >&2; exit 1; }
log() { printf '\n== %s ==\n' "$*"; }

NEW=${1:-}
[[ $# -eq 1 && $NEW =~ ^[0-9a-f]{40}$ ]] || { echo "uso: $0 <sha de 40 caracteres>" >&2; exit 2; }
[[ -r $APP_DIR/.env ]] || die "$APP_DIR/.env não encontrado."
[[ -r $COMPOSE_FILE ]] || die "$COMPOSE_FILE não encontrado."

exec 9>/run/lock/tramaki-staging-deploy.lock
flock -w 300 9 || die "outro deploy em andamento."

# Só o que este script define chega ao compose (o sudo já limpou o resto do ambiente).
unset TRAMAKI_REGISTRY WEB_PORT LANDING_PORT POSTGRES_NETWORK
[[ -n ${SMTP_PASSWORD:-} ]] || unset SMTP_PASSWORD

DOCKER_CONFIG=$(mktemp -d /run/tramaki-deploy-docker.XXXXXX)
export DOCKER_CONFIG
trap 'rm -rf "$DOCKER_CONFIG"' EXIT
if [[ -n ${GHCR_TOKEN:-} ]]; then
  printf '%s' "$GHCR_TOKEN" | docker login ghcr.io -u "${GHCR_USER:-tramaki-deploy}" --password-stdin >/dev/null
fi
unset GHCR_TOKEN

compose() { docker compose -f "$COMPOSE_FILE" --project-directory "$APP_DIR" -p tramaki-staging "$@"; }

healthy() {
  local body
  curl -fsS -m 5 -o /dev/null "$WEB_URL/" || return 1
  body=$(curl -fsS -m 5 "$WEB_URL/api/health") || return 1
  [[ $body == *'"status":"ok"'* ]] || return 1
  curl -fsS -m 5 -o /dev/null "$WEB_URL/api/auth-config" || return 1
  curl -fsS -m 5 -o /dev/null "$LANDING_URL/" || return 1
  curl -fsS -m 5 -o /dev/null "$LANDING_URL/en/" || return 1
}

wait_healthy() {
  local _
  for _ in $(seq 1 20); do
    healthy && return 0
    sleep 3
  done
  return 1
}

deploy_tag() {
  export IMAGE_TAG=$1
  compose pull --policy missing -q && compose up -d --no-build --remove-orphans --wait --wait-timeout 180 && wait_healthy
}

previous=$(cat "$CURRENT_FILE" 2>/dev/null || true)
[[ -z $previous || $previous =~ ^[0-9a-f]{40}$ ]] || previous=

log "deploy $NEW (o server aplica as migrations)"
if deploy_tag "$NEW"; then
  printf '%s\n' "$NEW" >"$CURRENT_FILE.new" && mv "$CURRENT_FILE.new" "$CURRENT_FILE"
  echo "deploy ok: $NEW"
else
  # Repo público: os logs dos containers (IPs, URLs, ids) ficam num arquivo só do root, não no Actions.
  install -d -m 700 "$LOG_DIR" || true
  logfile=$LOG_DIR/fail-$(date +%Y%m%d-%H%M%S)-${NEW:0:12}.log
  (umask 077; compose logs --no-color --tail 200 server collab web landing >"$logfile" 2>&1 || true)
  { ls -1t "$LOG_DIR"/fail-*.log 2>/dev/null | tail -n +11 | xargs -r rm -f; } || true
  compose ps --format '{{.Service}} {{.State}} {{.Status}}' >&2 || true
  echo "logs dos containers no Pi (root): $logfile" >&2
  if [[ -n $previous && $previous != "$NEW" ]]; then
    log "voltando para $previous"
    deploy_tag "$previous" || die "a versão anterior também não respondeu: ver 'docker compose logs' no Pi."
    die "a versão nova não ficou saudável; voltei para $previous."
  fi
  die "a versão nova não ficou saudável (sem versão anterior para voltar)."
fi

log "limpeza"
# Só imagens deste projeto (label) que nenhum container usa; continuam no GHCR para rollback.
docker image prune -af --filter label=com.tramaki.project=tramaki >/dev/null
