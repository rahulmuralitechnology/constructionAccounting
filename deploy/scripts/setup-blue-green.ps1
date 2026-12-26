[CmdletBinding()]
param(
  [switch]$Force
)

$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$LiveRoot = if ($env:LOCALAPPDATA) {
  Join-Path $env:LOCALAPPDATA 'LedgerWorks\server'
} else {
  'C:\Users\User\AppData\Local\LedgerWorks\server'
}

if (-not (Test-Path $LiveRoot)) {
  throw "Live server directory not found at $LiveRoot"
}

$srcLib = Join-Path $RepoRoot 'deploy\windows\blue-green-lib.mjs'
$srcSup = Join-Path $RepoRoot 'deploy\windows\run-server.mjs'
$dstLib = Join-Path $LiveRoot 'blue-green-lib.mjs'
$dstSup = Join-Path $LiveRoot 'run-server.mjs'

if (-not (Test-Path $srcLib)) { throw "Missing source file: $srcLib" }
if (-not (Test-Path $srcSup)) { throw "Missing source file: $srcSup" }

function Test-FilesMatch {
  param([string]$PathA, [string]$PathB)
  if (-not (Test-Path $PathA) -or -not (Test-Path $PathB)) { return $false }
  return ((Get-FileHash $PathA -Algorithm SHA256).Hash -eq (Get-FileHash $PathB -Algorithm SHA256).Hash)
}

function Invoke-RobocopyMirror {
  param([string]$Source, [string]$Dest)
  if (-not (Test-Path $Source)) { throw "Source directory missing: $Source" }
  New-Item -ItemType Directory -Force -Path $Dest | Out-Null
  & robocopy $Source $Dest /MIR /R:2 /W:1 /NFL /NDL /NJH /NJS /NC /NS | Out-Null
  if ($LASTEXITCODE -gt 7) {
    throw "robocopy $Source -> $Dest failed with exit code $LASTEXITCODE"
  }
  $global:LASTEXITCODE = 0
}

function Get-HeaderFirstValue {
  param($Headers, [string]$Name)
  if (-not $Headers) { return $null }
  $val = $Headers[$Name]
  if (-not $val) { return $null }
  if ($val -is [System.Array]) { return [string]$val[0] }
  return [string]$val
}

$controlUp = $false
try {
  $st = Invoke-RestMethod -Uri 'http://127.0.0.1:48081/status' -TimeoutSec 2
  if ($st -and $st.active) { $controlUp = $true }
} catch {
  $controlUp = $false
}

if (-not $Force -and $controlUp -and (Test-FilesMatch $srcLib $dstLib) -and (Test-FilesMatch $srcSup $dstSup)) {
  Write-Host "Blue-Green supervisor is already up-to-date and running (active slot: $($st.active))." -ForegroundColor Green
  exit 0
}

Write-Host "Bootstrapping Blue-Green supervisor on $LiveRoot ..." -ForegroundColor Cyan

# Back up previous run-server.mjs and Caddyfile before upgrading
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupDir = Join-Path $LiveRoot "backups\pre-blue-green-$stamp"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
if (Test-Path $dstSup) {
  Copy-Item -Force $dstSup (Join-Path $backupDir 'run-server.mjs')
}
$liveCaddyfile = Join-Path $LiveRoot 'Caddyfile'
if (Test-Path $liveCaddyfile) {
  Copy-Item -Force $liveCaddyfile (Join-Path $backupDir 'Caddyfile')
}

# Ensure slot directory tree
$slotsRoot = Join-Path $LiveRoot 'slots'
foreach ($slot in @('blue', 'green')) {
  New-Item -ItemType Directory -Force -Path (Join-Path $slotsRoot "$slot\api") | Out-Null
  New-Item -ItemType Directory -Force -Path (Join-Path $slotsRoot "$slot\web") | Out-Null
}

# Seed blue slot from current live server\api and server\web if not already populated
$blueEntry = Join-Path $slotsRoot 'blue\api\dist\index.js'
if (-not (Test-Path $blueEntry)) {
  $legacyApi = Join-Path $LiveRoot 'api'
  $legacyWeb = Join-Path $LiveRoot 'web'
  if (-not (Test-Path (Join-Path $legacyApi 'dist\index.js'))) {
    throw "Legacy API entry not found at $legacyApi\dist\index.js"
  }
  if (-not (Test-Path (Join-Path $legacyWeb 'index.html'))) {
    throw "Legacy Web index not found at $legacyWeb\index.html"
  }
  Write-Host "  Seeding initial 'blue' slot from existing server\api and server\web..."
  Invoke-RobocopyMirror $legacyApi (Join-Path $slotsRoot 'blue\api')
  Invoke-RobocopyMirror $legacyWeb (Join-Path $slotsRoot 'blue\web')

  $statePath = Join-Path $LiveRoot 'active-slot.json'
  if (-not (Test-Path $statePath)) {
    $initState = @{
      active = 'blue'
      previous = $null
      ports = @{ blue = 3001; green = 3002 }
      updatedAt = (Get-Date).ToUniversalTime().ToString('o')
      releases = @{}
    } | ConvertTo-Json -Depth 5
    [System.IO.File]::WriteAllText($statePath, ($initState + "`n"), [System.Text.UTF8Encoding]::new($false))
  }
}

# Sync blue-green supervisor and backup/restore scripts (never touching pgdata, storage, .env, s3.json, pgsql, bin, updates)
Copy-Item -Force $srcLib $dstLib
Copy-Item -Force $srcSup $dstSup
foreach ($extraScript in @('backup-run.mjs', 'git-backup-lib.mjs', 'decrypt-backup.mjs', 'restore-from-git.mjs', 'Restore-From-Git.cmd')) {
  $srcExtra = Join-Path $RepoRoot "deploy\windows\$extraScript"
  if (Test-Path $srcExtra) {
    Copy-Item -Force $srcExtra (Join-Path $LiveRoot $extraScript)
  }
}
$launcherSrc = Join-Path $RepoRoot 'deploy\windows\Restore-From-Git.cmd'
if ((Test-Path $launcherSrc) -and (Test-Path 'D:\LedgerWorks-Backups')) {
  Copy-Item -Force $launcherSrc 'D:\LedgerWorks-Backups\Restore-From-Git.cmd'
}

# Stop ONLY old supervisor, old Caddy, and API node.exe processes (keep PostgreSQL, SeaweedFS, ngrok, mcp-bridge alive)
Write-Host "  Stopping legacy supervisor, Caddy, and API processes..."
& schtasks.exe /End /TN 'LedgerWorks-Server' 2>$null | Out-Null
$global:LASTEXITCODE = 0

Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
  Where-Object {
    $_.CommandLine -like '*LedgerWorks\server\run-server.mjs*' -or
    $_.CommandLine -like '*LedgerWorks\server\api*' -or
    $_.CommandLine -like '*LedgerWorks\server\slots\*'
  } |
  ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  }

Get-Process -Name 'caddy' -ErrorAction SilentlyContinue |
  Where-Object { $_.Path -like "$LiveRoot*" } |
  Stop-Process -Force -ErrorAction SilentlyContinue

Start-Sleep -Seconds 1

Write-Host "  Starting upgraded Blue-Green supervisor..."
& schtasks.exe /Run /TN 'LedgerWorks-Server' 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  $global:LASTEXITCODE = 0
  $vbs = Join-Path $LiveRoot 'start-server.vbs'
  if (Test-Path $vbs) {
    Start-Process wscript.exe -ArgumentList "`"$vbs`""
  } else {
    Start-Process node.exe -ArgumentList "`"$dstSup`"" -WindowStyle Hidden
  }
}
$global:LASTEXITCODE = 0

# Poll up to 30s for both control plane and Caddy /api/health
$ready = $false
$statusObj = $null
$healthRes = $null
for ($i = 0; $i -lt 30; $i++) {
  try {
    $statusObj = Invoke-RestMethod -Uri 'http://127.0.0.1:48081/status' -TimeoutSec 2
    $healthRes = Invoke-WebRequest -Uri 'http://127.0.0.1:8080/api/health' -UseBasicParsing -TimeoutSec 2
    if ($statusObj -and $statusObj.active -and $healthRes.StatusCode -eq 200 -and $statusObj.caddyHealthy) {
      $ready = $true
      break
    }
  } catch {
    # Still booting
  }
  Start-Sleep -Seconds 1
}

if (-not $ready) {
  $supLog = Join-Path $LiveRoot 'logs\supervisor.log'
  if (Test-Path $supLog) {
    Write-Host "--- Last 30 lines of logs\supervisor.log ---" -ForegroundColor Red
    Get-Content $supLog -Tail 30
  }
  throw "Blue-Green supervisor failed to become ready within 30s."
}

$active = [string]$statusObj.active
$port = $statusObj.ports.$active
$webSlotHdr = Get-HeaderFirstValue $healthRes.Headers 'X-LedgerWorks-Web-Slot'
Write-Host "Blue-Green supervisor ready! Active slot: $active (port $port), Caddy web slot header: $webSlotHdr" -ForegroundColor Green
