param([switch]$Install)
$ErrorActionPreference = 'Stop'
$programRoot = [IO.Path]::GetFullPath((Split-Path $PSScriptRoot -Parent))
$cacheRoot = Join-Path $env:LOCALAPPDATA 'AIMS\TKXDPM.20261-07\Programming'
$cacheModules = Join-Path $cacheRoot 'node_modules'
$localModules = Join-Path $programRoot 'node_modules'
[IO.Directory]::CreateDirectory($cacheModules) | Out-Null
if (Test-Path -LiteralPath $localModules) {
  $item = Get-Item -LiteralPath $localModules -Force
  if ($item.LinkType) {
    if ([IO.Path]::GetFullPath([string]$item.Target).TrimEnd('\') -ne $cacheModules.TrimEnd('\')) { throw 'node_modules points to a different target; no changes made.' }
  } else {
    # Preserve incomplete USB installation instead of recursively deleting it.
    $saved = Join-Path $programRoot ('.npm-incomplete-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    if (-not $saved.StartsWith($programRoot + '\.npm-incomplete-')) { throw 'Invalid backup path.' }
    Move-Item -LiteralPath $localModules -Destination $saved
    Write-Output ('Previous installation preserved: ' + $saved)
  }
}
if (-not (Test-Path -LiteralPath $localModules)) {
  New-Item -ItemType Junction -Path $localModules -Target $cacheModules | Out-Null
}
# Correct links in a cache reused from the earlier coding checkout.
foreach ($workspace in @('api','web')) {
  $link = Join-Path $cacheModules ('@aims\' + $workspace)
  $target = Join-Path $programRoot ('apps\' + $workspace)
  if (Test-Path -LiteralPath $link) {
    $item = Get-Item -LiteralPath $link -Force
    if ($item.LinkType -ne 'Junction') { throw ('Unexpected workspace link type: ' + $link) }
    if ([IO.Path]::GetFullPath([string]$item.Target).TrimEnd('\') -ne $target.TrimEnd('\')) { Remove-Item -LiteralPath $link -Force }
  }
  if (-not (Test-Path -LiteralPath $link)) {
    [IO.Directory]::CreateDirectory((Split-Path $link -Parent)) | Out-Null
    New-Item -ItemType Junction -Path $link -Target $target | Out-Null
  }
}
Write-Output ('Dependencies on SSD: ' + $cacheModules)
if ($Install) {
  Push-Location $programRoot
  try {
    & npm.cmd ci --prefer-offline --no-audit --no-fund --loglevel=info
    if ($LASTEXITCODE -ne 0) { throw ('npm ci failed: ' + $LASTEXITCODE) }
  } finally { Pop-Location }
}