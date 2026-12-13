#!/usr/bin/env bash
# Deploy do staging no Pi: roda no runner self-hosted (conta tramaki-deploy, sem sudo), a partir do checkout.
# As imagens arm64 já estão no GHCR (tag = SHA). Aqui só copia o compose para /opt/tramaki-staging
# (onde ficam o .env e a tag implantada) e faz pull, troca dos containers e checagem. O server aplica
# as migrations ao subir. Se a versão nova não ficar saudável, volta para a última que ficou.
# Migrations só andam para frente: voltar a versão troca as imagens, não desfaz o esquema.
#
# Uso (o workflow já fez o login no GHCR):
#   IMAGE_TAG=<sha> infra/deploy.sh
set -euo pipefail

readonly APP_DIR=${TRAMAKI_APP_DIR:-/opt/tramaki-staging}
readonly CURRENT_FILE=$APP_DIR/deployed-tag
readonly WEB_URL=http://127.0.0.1:${WEB_PORT:-8104}
readonly LANDING_URL=http://127.0.0.1:${LANDING_PORT:-8105}

compose() { docker compose -f "$APP_DIR/compose.yaml" --project-directory "$APP_DIR" "$@"; }
log() { printf '\n== %s ==\n' "$*"; }
die() {
  printf 'ERRO: %s\n' "$*" >&2
  exit 1
}

healthy() {
  # O nginx do web serve o app e encaminha a API; o auth-config prova que o server responde por ele.
  local body
  curl -fsS -m 5 -o /dev/null "$WEB_URL/" || return 1
  body=$(curl -fsS -m 5 "$WEB_URL/api/health") || return 1
  [[ $body == *'"status":"ok"'* ]] || return 1
  curl -fsS -m 5 -o /dev/null "$WEB_URL/api/auth-config" || return 1
  # Landing (staging.tramaki.com): as duas páginas pré-renderizadas.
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

start() {
  compose up -d --no-build --remove-orphans --wait --wait-timeout 180 && wait_healthy
}

[[ ${IMAGE_TAG:-} =~ ^[0-9a-f]{40}$ ]] || die "IMAGE_TAG deve ser o SHA completo do commit."
[[ -r $APP_DIR/.env ]] || die "$APP_DIR/.env não encontrado (rode o bootstrap no Pi)."
install -m 640 "$(dirname "${BASH_SOURCE[0]}")/compose.staging.yaml" "$APP_DIR/compose.yaml"
export IMAGE_TAG
# SMTP_PASSWORD vem do segredo do Environment "staging". Vazio (segredo não criado), sai do ambiente para o
# compose usar o valor do .env do Pi: variável do shell, mesmo vazia, ganharia do .env.
[[ -n ${SMTP_PASSWORD:-} ]] || unset SMTP_PASSWORD
previous=$(cat "$CURRENT_FILE" 2>/dev/null || true)

log "pull $IMAGE_TAG"
compose pull

log "subindo (o server aplica as migrations)"
if start; then
  printf '%s\n' "$IMAGE_TAG" >"$CURRENT_FILE"
  echo "deploy ok: $IMAGE_TAG"
else
  compose logs --tail 30 server collab web landing >&2 || true
  if [[ -n $previous && $previous != "$IMAGE_TAG" ]]; then
    log "voltando para $previous"
    export IMAGE_TAG=$previous
    if ! compose pull || ! start; then
      die "a versão anterior também não respondeu: ver 'docker compose logs' em $APP_DIR."
    fi
    die "a versão nova não ficou saudável; voltei para $previous."
  fi
  die "a versão nova não ficou saudável (sem versão anterior para voltar)."
fi

log "limpeza"
# Só imagens deste projeto (label) que nenhum container usa; continuam no GHCR para rollback.
docker image prune -af --filter label=com.tramaki.project=tramaki >/dev/null
