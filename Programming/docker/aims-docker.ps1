param(
  [ValidateSet('Up','Stop','Status','Logs','Config','Backup')]
  [string]$Action = 'Status'
)
$ErrorActionPreference = 'Stop'
$compose = Join-Path $PSScriptRoot 'compose.yaml'
if (-not (Test-Path -LiteralPath $compose)) { $compose = Join-Path (Split-Path $PSScriptRoot -Parent) 'compose.yaml' }
if (-not (Test-Path -LiteralPath $compose)) { throw 'compose.yaml not found.' }
$compose = (Resolve-Path -LiteralPath $compose).Path
# Port comes from AIMS_DB_PORT, otherwise from DATABASE_URL in the .env next to compose.yaml, so the two never differ.
$envFile = Join-Path (Split-Path $compose -Parent) '.env'
if (-not $env:AIMS_DB_PORT -and (Test-Path -LiteralPath $envFile)) {
  $settings = Get-Content -LiteralPath $envFile
  $port = $settings | Select-String -Pattern '^\s*AIMS_DB_PORT\s*=\s*(\d+)' | Select-Object -First 1
  if (-not $port) { $port = $settings | Select-String -Pattern '^\s*DATABASE_URL\s*=.*@(?:127\.0\.0\.1|localhost):(\d+)/' | Select-Object -First 1 }
  if ($port) { $env:AIMS_DB_PORT = $port.Matches[0].Groups[1].Value }
}
function Invoke-Compose {
  param([string[]]$Arguments)
  & docker compose --file $compose @Arguments
  if ($LASTEXITCODE -ne 0) { throw "Docker Compose failed: $LASTEXITCODE" }
}
switch ($Action) {
  'Up' { Invoke-Compose -Arguments @('up','-d','--wait','postgres') }
  'Stop' { Invoke-Compose -Arguments @('stop','postgres') }
  'Status' { Invoke-Compose -Arguments @('ps','-a') }
  'Logs' { Invoke-Compose -Arguments @('logs','--tail','100','postgres') }
  'Config' { Invoke-Compose -Arguments @('config','--quiet') }
  'Backup' {
    # AIMS_BACKUP_DIR selects the folder; otherwise the existing folder on drive D, otherwise the user profile.
    $backupRoot = $env:AIMS_BACKUP_DIR
    if (-not $backupRoot) { $backupRoot = 'D:\DockerData\AIMS\backups' }
    if (-not $env:AIMS_BACKUP_DIR -and -not (Test-Path -LiteralPath $backupRoot)) { $backupRoot = Join-Path $HOME 'AIMS-backups' }
    [IO.Directory]::CreateDirectory($backupRoot) | Out-Null
    $name = 'aims-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0,8) + '.dump'
    $containerPath = '/tmp/' + $name
    Invoke-Compose -Arguments @('exec','-T','postgres','pg_dump','-U','aims','-d','aims','-Fc','-f',$containerPath)
    Invoke-Compose -Arguments @('cp',('postgres:' + $containerPath),(Join-Path $backupRoot $name))
    Write-Output ('Backup saved: ' + (Join-Path $backupRoot $name))
  }
}