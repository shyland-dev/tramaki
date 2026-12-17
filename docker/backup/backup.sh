#!/bin/sh
# Backup automático do self-host (ADR 0035), no container `backup` do compose.yaml.
#   backup.sh        agenda: um backup por dia, no horário de BACKUP_TIME
#   backup.sh now    um backup agora: docker compose exec backup sh /backup.sh now
# Cada backup é restaurado num Postgres temporário, dentro deste container, antes de valer. Só depois os
# antigos saem. O resultado vai para a tabela instance_backup, que o /admin mostra.
set -eu

DIR=/backups
STATE="$DIR/.last-auto"
WORK=/tmp/tramaki-backup
TIME="${BACKUP_TIME:-03:00}"
KEEP="${BACKUP_KEEP:-7}"
RETRY_SECONDS=3600

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }
fail() { log "FALHOU: $*"; echo "$*" >"$WORK/error"; return 1; }

case $KEEP in '' | *[!0-9]* | 0) echo "BACKUP_KEEP precisa ser um número maior que zero." >&2; exit 1 ;; esac
date -d "$TIME" +%s >/dev/null 2>&1 || { echo "BACKUP_TIME precisa ser HH:MM." >&2; exit 1; }

# O dono da pasta no host também é o dono dos arquivos: sem isso só o root conseguiria copiá-los.
own() { chown "$(stat -c %u:%g "$DIR")" "$@"; }

# A primeira linha do erro diz o motivo; as outras são detalhe.
reason() { grep -m 1 . "$WORK/log" || echo "sem detalhes"; }

sql() { psql -v ON_ERROR_STOP=1 -qtA "$@"; }

# Sobe um Postgres vazio sem rede, restaura o arquivo nele e conta as páginas.
verify() {
  data="$WORK/data"
  rm -rf "$data"
  mkdir -p "$data"
  chown postgres "$WORK" "$data"
  gosu postgres initdb -D "$data" -U postgres --auth=trust -E UTF8 >/dev/null 2>"$WORK/log" || return 1
  gosu postgres pg_ctl -D "$data" -l "$WORK/server.log" -w -t 60 \
    -o "-c listen_addresses='' -c port=5432 -c unix_socket_directories=$WORK -c fsync=off -c autovacuum=off -c shared_buffers=32MB -c max_connections=10" \
    start >/dev/null 2>"$WORK/log" || return 1
  status=0
  env -u PGPASSWORD PGHOST="$WORK" PGPORT=5432 PGUSER=postgres PGDATABASE=postgres \
    pg_restore --exit-on-error --no-owner --no-privileges -d postgres "$1" 2>"$WORK/log" || status=1
  if [ "$status" = 0 ]; then
    pages=$(env -u PGPASSWORD PGHOST="$WORK" PGPORT=5432 PGUSER=postgres PGDATABASE=postgres psql -v ON_ERROR_STOP=1 -qtA \
      -c 'select count(*) from page' 2>"$WORK/log") || status=1
  fi
  gosu postgres pg_ctl -D "$data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$data"
  return "$status"
}

backup() {
  # UTC: a ordem dos nomes não muda com o fuso nem com o horário de verão.
  stamp=$(date -u +%Y%m%d-%H%M%SZ)
  file="tramaki-auto-$stamp.dump"
  partial="$DIR/.$file.partial"
  pages=''
  # Sobra de um backup interrompido (container desligado no meio).
  rm -f "$DIR"/.tramaki-auto-*.partial
  log "Salvando o banco em $file..."
  if ! pg_dump -Fc -f "$partial" 2>"$WORK/log"; then
    rm -f "$partial"
    fail "pg_dump: $(reason)"
    return 1
  fi
  size=$(stat -c %s "$partial")
  log "Testando a restauração..."
  if ! verify "$partial"; then
    rm -f "$partial"
    fail "restauração: $(reason)"
    return 1
  fi
  chmod 600 "$partial"
  own "$partial"
  mv "$partial" "$DIR/$file"
  log "Pronto: $file ($size bytes, $pages páginas restauradas no teste)."
  # Os nomes têm a data, então a ordem alfabética é a das datas. Outros arquivos da pasta ficam.
  # shellcheck disable=SC2012
  ls -1r "$DIR"/tramaki-auto-*.dump | tail -n "+$((KEEP + 1))" | while read -r old; do
    rm -f "$old"
    log "Apagado: $(basename "$old")"
  done
}

# Um por vez: o `now` pode chegar com o agendado rodando.
run() {
  exec 9>/tmp/backup.lock
  flock -n 9 || { log "Já há um backup em andamento."; return 1; }
  rm -rf "$WORK"
  mkdir -p "$WORK"
  started=$(date +%s)
  if backup; then
    touch "$STATE"
    own "$STATE"
    echo "insert into instance_backup (file, size_bytes, pages, seconds)
      values (:'file', :'size', :'pages', :'seconds')" |
      sql -v file="$file" -v size="$size" -v pages="$pages" -v seconds="$(($(date +%s) - started))" ||
      log "O backup está salvo, mas o resultado não foi para o /admin."
    rm -f /tmp/backup-failed
    result=0
  else
    touch /tmp/backup-failed
    echo "insert into instance_backup (error, seconds) values (left(:'error', 500), :'seconds')" |
      sql -v error="$(cat "$WORK/error")" -v seconds="$(($(date +%s) - started))" || true
    result=1
  fi
  rm -rf "$WORK"
  exec 9>&-
  return "$result"
}

# O horário mais recente que já passou: hoje, ou ontem se ainda não chegou a hora.
last_slot() {
  slot=$(date -d "$TIME" +%s)
  [ "$slot" -le "$(date +%s)" ] || slot=$((slot - 86400))
  echo "$slot"
}

case "${1:-schedule}" in
  now)
    run
    ;;
  schedule)
    if [ "${BACKUP_ENABLED:-true}" != true ]; then
      log "Backup automático desligado (BACKUP_ENABLED)."
      exec sleep infinity
    fi
    trap 'exit 0' TERM INT
    log "Um backup por dia às $TIME, guardando os $KEEP mais novos."
    retry_at=0
    while true; do
      done_at=$(stat -c %Y "$STATE" 2>/dev/null || echo 0)
      # A máquina desligada na hora marcada faz o backup quando voltar. Instalação nova: espera as tabelas.
      if [ "$done_at" -lt "$(last_slot)" ] && [ "$(date +%s)" -ge "$retry_at" ] &&
        [ "$(sql -c "select to_regclass('instance_backup') is not null" 2>/dev/null)" = t ]; then
        # Subshell: uma falha não derruba a agenda.
        (run) || retry_at=$(($(date +%s) + RETRY_SECONDS))
      fi
      sleep 60 &
      wait $!
    done
    ;;
  *)
    echo "Uso: backup.sh [now]" >&2
    exit 2
    ;;
esac
