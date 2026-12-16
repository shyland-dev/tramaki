#!/usr/bin/env bash
# Instalador do Tramaki self-host (issue #228): o mesmo comando na primeira vez e nas próximas.
# Confere o git e o Docker, baixa o repo (ou só as versões novas, se já existir) e chama o
# scripts/self-host-tunnel.sh, que sobe o app com um endereço HTTPS, sem domínio e sem email, ou, se
# ele já estiver rodando, mostra o menu (atualizar de versão, acertar o endereço, desligar).
#
# Uso (Linux, macOS, WSL ou Git Bash no Windows):
#   curl -fsSL https://raw.githubusercontent.com/shyland-dev/tramaki/staging/scripts/install.sh | bash
# No CMD ou no PowerShell do Windows, use o install.ps1 (ele chama este script pelo Git Bash).
#
# Variáveis opcionais:
#   TRAMAKI_DIR       pasta do repo (padrão: ~/tramaki)
#   TRAMAKI_REPO_URL  repo a clonar (padrão: https://github.com/shyland-dev/tramaki.git)
# Argumentos depois de "bash -s --" vão para o self-host-tunnel.sh (ex.: update, status, stop).
#
# Tudo fica dentro de main, chamada na última linha: se o download for cortado no meio, nada roda.
set -euo pipefail

main() {
  local dir=${TRAMAKI_DIR:-$HOME/tramaki}
  local repo_url=${TRAMAKI_REPO_URL:-https://github.com/shyland-dev/tramaki.git}
  local os
  os=$(detect_os)

  title "Tramaki: instalador"
  check_git "$os"
  check_docker "$os"
  get_repo "$dir" "$repo_url"

  title "Abrindo o Tramaki"
  cd "$dir"
  # Com "curl | bash" a entrada é o próprio download: as perguntas do script precisam do terminal.
  local script
  script=$(latest_script)
  if [[ ! -t 0 ]] && (: </dev/tty) 2>/dev/null; then
    exec bash "$script" "$@" </dev/tty
  fi
  exec bash "$script" "$@"
}

# O script mais novo, e não o da versão instalada: senão o menu só mudaria depois de atualizar. A cópia
# fica em .git/, fora dos arquivos do repo, e de lá o script também acha a raiz (a pasta de cima).
# Com mudanças locais no script, ou sem a branch no repo, vale o da pasta.
latest_script() {
  local current=scripts/self-host-tunnel.sh copy=.git/self-host-tunnel.sh
  if git diff --quiet HEAD -- "$current" 2>/dev/null &&
    git show "origin/staging:$current" >"$copy.tmp" 2>/dev/null && [[ -s $copy.tmp ]]; then
    mv -f "$copy.tmp" "$copy"
    printf '%s\n' "$copy"
  else
    rm -f "$copy.tmp"
    printf '%s\n' "$current"
  fi
}

# ---- Saída ----

if [[ -t 1 ]]; then
  bold=$'\e[1m' green=$'\e[32m' yellow=$'\e[33m' red=$'\e[31m' reset=$'\e[0m'
else
  bold='' green='' yellow='' red='' reset=''
fi
title() { printf '\n%s==> %s%s\n' "$bold" "$1" "$reset"; }
info() { printf '    %s\n' "$1"; }
ok() { printf '    %s✓%s %s\n' "$green" "$reset" "$1"; }
# Explica o que falta e para: o instalador nunca instala programas no computador.
stop() {
  printf '\n    %s✗ %s%s\n' "$red" "$1" "$reset"
  shift
  local line
  for line in "$@"; do printf '      %s\n' "$line"; done
  printf '\n    %sDepois, rode o mesmo comando de novo.%s\n\n' "$yellow" "$reset"
  exit 1
}

detect_os() {
  case "$(uname -s)" in
    Linux*) grep -qi microsoft /proc/version 2>/dev/null && echo wsl || echo linux ;;
    Darwin*) echo macos ;;
    MINGW* | MSYS* | CYGWIN*) echo windows ;;
    *) echo other ;;
  esac
}

# ---- Requisitos ----

check_git() {
  title "Conferindo o git"
  if command -v git >/dev/null 2>&1; then
    ok "$(git --version)"
    return
  fi
  case $1 in
    macos) stop "Falta o git." "Abra o Terminal e rode: xcode-select --install" ;;
    linux | wsl)
      stop "Falta o git." \
        "Ubuntu ou Debian: sudo apt-get install -y git" \
        "Fedora: sudo dnf install -y git" ;;
    *) stop "Falta o git." "Instale o Git for Windows: https://git-scm.com/download/win" ;;
  esac
}

check_docker() {
  title "Conferindo o Docker"
  local desktop="Instale o Docker Desktop: https://www.docker.com/products/docker-desktop/"
  if ! command -v docker >/dev/null 2>&1; then
    case $1 in
      linux)
        stop "Falta o Docker." \
          "Instale pelo guia oficial: https://docs.docker.com/engine/install/" \
          "Depois, para usar sem sudo: sudo usermod -aG docker \$USER (e saia e entre de novo na sessão)." ;;
      wsl)
        stop "O Docker não está disponível neste Linux do Windows (WSL)." \
          "$desktop" \
          "No Docker Desktop, ligue Settings > Resources > WSL integration para esta distribuição." ;;
      *) stop "Falta o Docker." "$desktop" ;;
    esac
  fi
  if ! docker info >/dev/null 2>&1; then
    case $1 in
      linux)
        stop "O Docker está instalado, mas não respondeu." \
          "Ligue o serviço: sudo systemctl start docker" \
          "Se o erro for de permissão: sudo usermod -aG docker \$USER (e saia e entre de novo na sessão)." ;;
      *) stop "O Docker está instalado, mas fechado." "Abra o Docker Desktop e espere ele dizer que está rodando." ;;
    esac
  fi
  docker compose version >/dev/null 2>&1 ||
    stop "Falta o Docker Compose (o comando \"docker compose\")." \
      "Atualize o Docker Desktop, ou no Linux instale o plugin: https://docs.docker.com/compose/install/linux/"
  ok "Docker $(docker version --format '{{.Server.Version}}' 2>/dev/null) com Compose $(docker compose version --short 2>/dev/null)"
}

# ---- Repo ----

get_repo() {
  local dir=$1 repo_url=$2
  title "Baixando o Tramaki"
  if [[ -d $dir/.git ]]; then
    [[ -f $dir/scripts/self-host-tunnel.sh ]] ||
      stop "A pasta $dir já existe e não é o Tramaki." "Escolha outra pasta: TRAMAKI_DIR=/outro/caminho"
    # Só busca as versões novas: trocar de versão é com o "Atualizar" do menu, que oferece o backup.
    # --force: uma pré-release pode ser refeita com a mesma tag, e sem isso o fetch recusa a tag nova.
    git -C "$dir" fetch --quiet --tags --force origin ||
      info "Sem acesso ao GitHub agora: sigo com a versão que já está na pasta."
    ok "Já baixado em $dir"
    return
  fi
  [[ ! -e $dir ]] ||
    stop "A pasta $dir já existe e não é o Tramaki." "Escolha outra pasta: TRAMAKI_DIR=/outro/caminho"
  git clone --quiet "$repo_url" "$dir" || stop "Não consegui baixar o Tramaki de $repo_url." "Confira a internet."
  # Os arquivos do compose acompanham a versão das imagens: começa na release mais recente.
  local latest
  # versionsort.suffix: 0.2.0-rc.1 vem antes de 0.2.0 (sem isso a pré-release passaria na frente).
  latest=$(git -C "$dir" -c versionsort.suffix=- tag --list 'v*' --sort=-v:refname | head -n 1)
  if [[ -n $latest ]]; then
    git -C "$dir" -c advice.detachedHead=false checkout --quiet "$latest"
    ok "Baixado em $dir (versão ${latest#v})"
  else
    ok "Baixado em $dir"
  fi
}

main "$@"; exit $?
