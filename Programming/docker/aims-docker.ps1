param(
  [ValidateSet('Up','Stop','Status','Logs','Config','Backup')]
  [string]$Action = 'Status'
)
$ErrorActionPreference = 'Stop'
$compose = Join-Path $PSScriptRoot 'compose.yaml'
if (-not (Test-Path -LiteralPath $compose)) { $compose = Join-Path (Split-Path $PSScriptRoot -Parent) 'compose.yaml' }
if (-not (Test-Path -LiteralPath $compose)) { throw 'compose.yaml not found.' }
$compose = (Resolve-Path -LiteralPath $compose).Path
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
    $backupRoot = 'D:\DockerData\AIMS\backups'
    if (-not (Test-Path -LiteralPath 'D:\')) { throw 'Drive D is unavailable.' }
    [IO.Directory]::CreateDirectory($backupRoot) | Out-Null
    $name = 'aims-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0,8) + '.dump'
    $containerPath = '/tmp/' + $name
    Invoke-Compose -Arguments @('exec','-T','postgres','pg_dump','-U','aims','-d','aims','-Fc','-f',$containerPath)
    Invoke-Compose -Arguments @('cp',('postgres:' + $containerPath),(Join-Path $backupRoot $name))
    Write-Output ('Backup saved: ' + (Join-Path $backupRoot $name))
  }
}