# Instalador do Tramaki self-host para o CMD e o PowerShell do Windows (issue #228).
# Confere o Git for Windows, acha o Git Bash dele e roda o scripts/install.sh, que faz o resto:
# confere o Docker, baixa o repo e sobe ou atualiza o app.
#
# Uso (o mesmo comando no CMD e no PowerShell):
#   powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/shyland-dev/tramaki/staging/scripts/install.ps1 | iex"
#
# Variáveis opcionais: TRAMAKI_DIR (pasta do repo; padrão %USERPROFILE%\tramaki) e TRAMAKI_INSTALL_URL
# (endereço do install.sh).
& {
  $ErrorActionPreference = 'Stop'
  # Acentos certos no console e TLS 1.2 para o GitHub (o PowerShell 5.1 pode começar sem ele).
  [Console]::OutputEncoding = [Text.Encoding]::UTF8
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  function Stop-Install([string]$Message, [string[]]$Lines) {
    Write-Host ''
    Write-Host "    x $Message" -ForegroundColor Red
    foreach ($line in $Lines) { Write-Host "      $line" }
    Write-Host ''
    Write-Host '    Depois, rode o mesmo comando de novo.' -ForegroundColor Yellow
    Write-Host ''
    exit 1
  }

  Write-Host ''
  Write-Host '==> Tramaki: instalador (Windows)'

  $git = Get-Command git -ErrorAction SilentlyContinue
  if (-not $git) {
    Stop-Install 'Falta o Git for Windows (ele traz o Git Bash, que roda o instalador).' @(
      'Baixe e instale: https://git-scm.com/download/win (pode aceitar as opções padrão).',
      'Ou no PowerShell: winget install --id Git.Git -e',
      'Depois, feche e abra o CMD ou o PowerShell.'
    )
  }

  # O bash do Git for Windows, e não o do WSL (C:\Windows\System32\bash.exe), que é outro Linux.
  $gitHome = Split-Path (Split-Path $git.Source)
  $candidates = @(
    (Join-Path $gitHome 'bin\bash.exe'),
    (Join-Path (Split-Path $gitHome) 'bin\bash.exe'),
    (Join-Path $env:ProgramFiles 'Git\bin\bash.exe')
  )
  $bash = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
  if (-not $bash) {
    Stop-Install 'Não achei o Git Bash.' @('Reinstale o Git for Windows: https://git-scm.com/download/win')
  }

  $url = if ($env:TRAMAKI_INSTALL_URL) { $env:TRAMAKI_INSTALL_URL } else {
    'https://raw.githubusercontent.com/shyland-dev/tramaki/staging/scripts/install.sh'
  }
  $script = Join-Path ([IO.Path]::GetTempPath()) 'tramaki-install.sh'
  try {
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $script
  } catch {
    Stop-Install 'Não consegui baixar o instalador.' @("Confira a internet. Endereço: $url")
  }

  # O resto (Docker, repo, subir ou atualizar) é igual em todos os sistemas: fica no install.sh.
  & $bash $script
  $code = $LASTEXITCODE
  Remove-Item $script -ErrorAction SilentlyContinue
  exit $code
}
