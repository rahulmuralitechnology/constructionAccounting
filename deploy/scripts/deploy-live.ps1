[CmdletBinding()]
param(
  [string[]]$Targets = @('all'),
  [switch]$SkipTests,
  [switch]$Backup,
  [switch]$NoBump,
  [switch]$Rollback,
  [switch]$Status,
  [switch]$KeepStandby,
  [int]$DrainSeconds = 5,
  [ValidateSet('', 'blue', 'green')][string]$Slot = ''
)

$ErrorActionPreference = 'Stop'
$totalWatch = [System.Diagnostics.Stopwatch]::StartNew()

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$LiveRoot = if ($env:LOCALAPPDATA) {
  Join-Path $env:LOCALAPPDATA 'LedgerWorks\server'
} else {
  'C:\Users\User\AppData\Local\LedgerWorks\server'
}

if (-not (Test-Path $LiveRoot)) {
  throw "Live server directory not found at $LiveRoot"
}

$ControlBaseUrl = 'http://127.0.0.1:48081'
$SetupScript = Join-Path $PSScriptRoot 'setup-blue-green.ps1'

function Invoke-Checked {
  param([string]$Label, [scriptblock]$Action)
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  Write-Host "`n==> $Label" -ForegroundColor Cyan
  & $Action
  if ($LASTEXITCODE -ne 0) {
    throw "$Label failed with exit code $LASTEXITCODE"
  }
  $sw.Stop()
  Write-Host ("    Done in {0:N1}s" -f $sw.Elapsed.TotalSeconds) -ForegroundColor Green
  return $sw.Elapsed.TotalSeconds
}

function Invoke-RobocopyMirror {
  param([string]$Source, [string]$Dest)
  if (-not (Test-Path $Source)) { throw "Source directory missing: $Source" }
  New-Item -ItemType Directory -Force -Path $Dest | Out-Null
  & robocopy $Source $Dest /MIR /R:2 /W:1 /NFL /NDL /NJH /NJS /NC /NS | Out-Null
  # Robocopy exit codes 0-7 indicate success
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

function Test-FilesMatch {
  param([string]$PathA, [string]$PathB)
  if (-not (Test-Path $PathA) -or -not (Test-Path $PathB)) { return $false }
  return ((Get-FileHash $PathA -Algorithm SHA256).Hash -eq (Get-FileHash $PathB -Algorithm SHA256).Hash)
}

function Invoke-ControlApi {
  param(
    [ValidateSet('GET', 'POST')][string]$Method,
    [string]$Path,
    $Body = $null,
    [int]$TimeoutSec = 60
  )
  $uri = "$ControlBaseUrl$Path"
  try {
    if ($null -ne $Body) {
      $json = $Body | ConvertTo-Json -Depth 8 -Compress
      return Invoke-RestMethod -Method $Method -Uri $uri -Body $json -ContentType 'application/json' -TimeoutSec $TimeoutSec
    }
    return Invoke-RestMethod -Method $Method -Uri $uri -TimeoutSec $TimeoutSec
  } catch {
    $detail = $_.Exception.Message
    if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
      $detail = "$detail -- $($_.ErrorDetails.Message)"
    }
    throw "Control API $Method $uri failed: $detail"
  }
}

function Ensure-BlueGreenSupervisor {
  $srcLib = Join-Path $RepoRoot 'deploy\windows\blue-green-lib.mjs'
  $srcSup = Join-Path $RepoRoot 'deploy\windows\run-server.mjs'
  $srcBackup = Join-Path $RepoRoot 'deploy\windows\backup-run.mjs'
  $srcGitBackupLib = Join-Path $RepoRoot 'deploy\windows\git-backup-lib.mjs'
  $srcDecryptBackup = Join-Path $RepoRoot 'deploy\windows\decrypt-backup.mjs'
  $dstLib = Join-Path $LiveRoot 'blue-green-lib.mjs'
  $dstSup = Join-Path $LiveRoot 'run-server.mjs'
  $dstBackup = Join-Path $LiveRoot 'backup-run.mjs'
  $dstGitBackupLib = Join-Path $LiveRoot 'git-backup-lib.mjs'
  $dstDecryptBackup = Join-Path $LiveRoot 'decrypt-backup.mjs'

  if ((Test-Path $srcBackup) -and -not (Test-FilesMatch $srcBackup $dstBackup)) {
    Copy-Item -Force $srcBackup $dstBackup
  }
  if ((Test-Path $srcGitBackupLib) -and -not (Test-FilesMatch $srcGitBackupLib $dstGitBackupLib)) {
    Copy-Item -Force $srcGitBackupLib $dstGitBackupLib
  }
  if ((Test-Path $srcDecryptBackup) -and -not (Test-FilesMatch $srcDecryptBackup $dstDecryptBackup)) {
    Copy-Item -Force $srcDecryptBackup $dstDecryptBackup
  }

  $needSetup = $false
  if (-not (Test-FilesMatch $srcLib $dstLib) -or -not (Test-FilesMatch $srcSup $dstSup)) {
    $needSetup = $true
  } else {
    try {
      $st = Invoke-RestMethod -Uri "$ControlBaseUrl/status" -TimeoutSec 2
      if (-not $st -or -not $st.active) { $needSetup = $true }
    } catch {
      $needSetup = $true
    }
  }

  if ($needSetup) {
    Invoke-Checked "Bootstrap / upgrade Blue-Green supervisor" {
      & $SetupScript
    } | Out-Null
  }
}

function Read-LiveEnvMap {
  $envPath = Join-Path $LiveRoot '.env'
  if (-not (Test-Path $envPath)) {
    throw "Live .env file not found at $envPath"
  }
  $map = @{}
  foreach ($line in Get-Content $envPath) {
    if ($line -match '^\s*([A-Z0-9_]+)=(.*)$') {
      $map[$Matches[1]] = $Matches[2].Trim()
    }
  }
  return $map
}

function Invoke-DbMigrations {
  param([string]$SlotApiDir)
  $seedJs = Join-Path $SlotApiDir 'dist\seed.js'
  if (-not (Test-Path $seedJs)) {
    throw "Migration runner not found at $seedJs"
  }
  $cfg = Read-LiveEnvMap
  $pgUser = $cfg['POSTGRES_USER']
  $pgPass = $cfg['POSTGRES_PASSWORD']
  $pgDb = $cfg['POSTGRES_DB']
  if (-not $pgUser -or -not $pgPass -or -not $pgDb) {
    throw "POSTGRES_USER, POSTGRES_PASSWORD, or POSTGRES_DB missing in $LiveRoot\.env"
  }
  $ngrokDomain = (($cfg['NGROK_DOMAIN'] -replace '^https?://', '') -replace '/+$', '')
  $publicUrl = if ($cfg['PUBLIC_URL']) {
    $cfg['PUBLIC_URL']
  } elseif ($ngrokDomain) {
    "https://$ngrokDomain"
  } else {
    'http://localhost:8080'
  }

  $envOverrides = @{
    NODE_ENV                   = 'production'
    APP_VERSION                = if ($cfg['APP_VERSION']) { $cfg['APP_VERSION'] } else { '1.0.0' }
    TRUST_PROXY                = 'true'
    PUBLIC_URL                 = $publicUrl
    LEDGERWORKS_TAILSCALE_HOST = if ($cfg['LEDGERWORKS_TAILSCALE_HOST']) { $cfg['LEDGERWORKS_TAILSCALE_HOST'] } else { 'ledgerworks-ts.localhost' }
    DATABASE_URL               = "postgres://${pgUser}:${pgPass}@127.0.0.1:5432/${pgDb}"
    APP_DB_PASSWORD            = $cfg['APP_DB_PASSWORD']
    S3_ENDPOINT                = 'http://127.0.0.1:8333'
    S3_REGION                  = 'us-east-1'
    S3_ACCESS_KEY              = $cfg['S3_ACCESS_KEY']
    S3_SECRET_KEY              = $cfg['S3_SECRET_KEY']
    S3_BUCKET                  = if ($cfg['S3_BUCKET']) { $cfg['S3_BUCKET'] } else { 'ledgerworks-attachments' }
    BACKUP_S3_BUCKET           = if ($cfg['BACKUP_S3_BUCKET']) { $cfg['BACKUP_S3_BUCKET'] } else { 'ledgerworks-backups' }
    MFA_ENCRYPTION_KEY         = $cfg['MFA_ENCRYPTION_KEY']
    MIGRATIONS_DIR             = (Join-Path $SlotApiDir 'migrations')
    UPDATES_DIR                = (Join-Path $LiveRoot 'updates')
  }

  $saved = @{}
  foreach ($k in $envOverrides.Keys) {
    $saved[$k] = [Environment]::GetEnvironmentVariable($k, 'Process')
    [Environment]::SetEnvironmentVariable($k, [string]$envOverrides[$k], 'Process')
  }

  try {
    & node.exe $seedJs
    if ($LASTEXITCODE -ne 0) {
      throw "Database migration runner ($seedJs) exited with code $LASTEXITCODE"
    }
  } finally {
    foreach ($k in $saved.Keys) {
      [Environment]::SetEnvironmentVariable($k, $saved[$k], 'Process')
    }
  }
}

function Get-SlotRuntimePackageJson {
  return '{"name":"ledgerworks-server-runtime","private":true,"type":"module"}' + "`n"
}

function Compare-DirectoryTrees {
  param([string]$DirA, [string]$DirB)
  if (-not (Test-Path $DirA)) { return $false }
  if (-not (Test-Path $DirB)) { return $true }
  $filesA = Get-ChildItem -Path $DirA -File -Recurse | Sort-Object FullName
  $filesB = Get-ChildItem -Path $DirB -File -Recurse | Sort-Object FullName
  if ($filesA.Count -ne $filesB.Count) { return $true }
  for ($i = 0; $i -lt $filesA.Count; $i++) {
    $relA = $filesA[$i].FullName.Substring($DirA.Length)
    $relB = $filesB[$i].FullName.Substring($DirB.Length)
    if ($relA -ne $relB) { return $true }
    if ((Get-FileHash $filesA[$i].FullName).Hash -ne (Get-FileHash $filesB[$i].FullName).Hash) {
      return $true
    }
  }
  return $false
}

function Show-BlueGreenStatus {
  param($StatusObj)
  Write-Host "`nLedgerWorks Blue-Green Status" -ForegroundColor Yellow
  Write-Host ("  Supervisor PID: {0}" -f $StatusObj.supervisorPid)
  Write-Host ("  Active Slot:    {0} (port {1})" -f $StatusObj.active, $StatusObj.ports.($StatusObj.active))
  Write-Host ("  Previous Slot:  {0}" -f $(if ($StatusObj.previous) { $StatusObj.previous } else { 'none' }))
  Write-Host ("  Caddy Healthy:  {0} (admin={1}, proxy={2})" -f $StatusObj.caddyHealthy, $StatusObj.caddyAdminOk, $StatusObj.caddyProxyOk)
  Write-Host ("  Updated At:     {0}" -f $(if ($StatusObj.updatedAt) { $StatusObj.updatedAt } else { 'n/a' }))
  Write-Host ""
  foreach ($s in @('blue', 'green')) {
    $info = $StatusObj.slots.$s
    $role = if ($info.active) { 'ACTIVE' } elseif ($info.previous) { 'STANDBY/PREV' } else { 'INACTIVE' }
    $rel = if ($info.release -and $info.release.gitSha) {
      "sha=$($info.release.gitSha) ver=$($info.release.appVersion) at=$($info.release.deployedAt)"
    } else {
      'n/a'
    }
    Write-Host ("  [{0,-5}] role={1,-12} port={2} healthy={3,-5} desired={4,-5} pid={5} release=({6})" -f `
      $s, $role, $info.port, $info.healthy, $info.desired, $(if ($info.pid) { $info.pid } else { '-' }), $rel)
  }
}

function Verify-LiveEndpoints {
  param(
    [string]$ExpectedSlot = '',
    [bool]$RequireApiSlotHeader = $false
  )
  Invoke-Checked "Verify live endpoints" {
    $healthRes = Invoke-WebRequest -Uri 'http://127.0.0.1:8080/api/health' -UseBasicParsing -TimeoutSec 5
    if ($healthRes.StatusCode -ne 200) {
      throw "GET /api/health returned HTTP $($healthRes.StatusCode)"
    }
    $apiHealth = $healthRes.Content | ConvertFrom-Json
    if ($apiHealth.status -ne 'ok') {
      throw "GET /api/health reported status '$($apiHealth.status)'"
    }
    $webSlotHdr = Get-HeaderFirstValue $healthRes.Headers 'X-LedgerWorks-Web-Slot'
    $apiSlotHdr = Get-HeaderFirstValue $healthRes.Headers 'X-LedgerWorks-Slot'
    if ($ExpectedSlot -and $webSlotHdr -ne $ExpectedSlot) {
      throw "Expected X-LedgerWorks-Web-Slot '$ExpectedSlot' on /api/health, got '$webSlotHdr'"
    }
    if ($ExpectedSlot -and $RequireApiSlotHeader -and $apiSlotHdr -ne $ExpectedSlot) {
      throw "Expected X-LedgerWorks-Slot '$ExpectedSlot' on /api/health, got '$apiSlotHdr'"
    }
    if ($ExpectedSlot -and $apiSlotHdr -and $apiSlotHdr -ne $ExpectedSlot) {
      throw "API slot header mismatch: expected '$ExpectedSlot', got '$apiSlotHdr'"
    }
    Write-Host ("    API Health:  " + ($apiHealth | ConvertTo-Json -Compress) + " (webSlot=$webSlotHdr, apiSlot=$apiSlotHdr)")

    $webRes = Invoke-WebRequest -Uri 'http://127.0.0.1:8080/' -UseBasicParsing -TimeoutSec 5
    if ($webRes.StatusCode -ne 200) {
      throw "GET / returned HTTP $($webRes.StatusCode)"
    }
    $rootWebSlot = Get-HeaderFirstValue $webRes.Headers 'X-LedgerWorks-Web-Slot'
    if ($ExpectedSlot -and $rootWebSlot -ne $ExpectedSlot) {
      throw "Expected X-LedgerWorks-Web-Slot '$ExpectedSlot' on /, got '$rootWebSlot'"
    }
    Write-Host ("    Web Local:   HTTP " + $webRes.StatusCode + " (webSlot=$rootWebSlot)")

    $pubRes = Invoke-WebRequest -Uri 'https://ledgerworks.tail1a01a7.ts.net/' -UseBasicParsing -TimeoutSec 8
    $pubWebSlot = Get-HeaderFirstValue $pubRes.Headers 'X-LedgerWorks-Web-Slot'
    Write-Host ("    Web Public:  HTTP " + $pubRes.StatusCode + " (https://ledgerworks.tail1a01a7.ts.net/, webSlot=$pubWebSlot)")

    $latestYml = (Invoke-WebRequest -Uri 'http://127.0.0.1:8080/updates/latest.yml' -UseBasicParsing -TimeoutSec 5).Content
    $verLine = ($latestYml -split "`n" | Where-Object { $_ -match '^version:' } | Select-Object -First 1).Trim()
    Write-Host ("    Desktop:     " + $verLine)
    $global:LASTEXITCODE = 0
  } | Out-Null
}

Push-Location $RepoRoot
try {
  # Mode 1: -Status
  if ($Status) {
    $st = Invoke-ControlApi -Method 'GET' -Path '/status' -TimeoutSec 5
    Show-BlueGreenStatus $st
    exit 0
  }

  # Mode 2: -Rollback
  if ($Rollback) {
    Write-Host "LedgerWorks Instant Blue-Green Rollback" -ForegroundColor Yellow
    $st = Invoke-ControlApi -Method 'GET' -Path '/status' -TimeoutSec 5
    $activeSlot = [string]$st.active
    $targetSlot = if ($Slot) { $Slot } else { [string]$st.previous }
    if (-not $targetSlot) {
      throw "No previous slot recorded to roll back to (active slot is '$activeSlot')."
    }
    if ($targetSlot -eq $activeSlot) {
      throw "Target rollback slot '$targetSlot' is already the active slot."
    }

    $targetApiDir = Join-Path $LiveRoot "slots\$targetSlot\api"
    $targetWebDir = Join-Path $LiveRoot "slots\$targetSlot\web"
    if (-not (Test-Path (Join-Path $targetApiDir 'dist\index.js'))) {
      throw "Rollback slot '$targetSlot' is missing API build at $targetApiDir\dist\index.js"
    }
    if (-not (Test-Path (Join-Path $targetWebDir 'index.html'))) {
      throw "Rollback slot '$targetSlot' is missing Web build at $targetWebDir\index.html"
    }

    $targetPort = [int]$st.ports.$targetSlot
    Invoke-Checked "Start rollback slot '$targetSlot' (port $targetPort)" {
      Invoke-ControlApi -Method 'POST' -Path "/slots/$targetSlot/start" -TimeoutSec 40 | Out-Null
      $h = Invoke-WebRequest -Uri "http://127.0.0.1:$targetPort/health" -UseBasicParsing -TimeoutSec 5
      if ($h.StatusCode -ne 200) {
        throw "Rollback slot '$targetSlot' returned HTTP $($h.StatusCode) on :$targetPort/health"
      }
      $global:LASTEXITCODE = 0
    } | Out-Null

    Invoke-Checked "Cutover Caddy: $activeSlot -> $targetSlot (drain ${DrainSeconds}s)" {
      $swRes = Invoke-ControlApi -Method 'POST' -Path '/switch' -Body @{
        target       = $targetSlot
        keepStandby  = [bool]$KeepStandby
        drainSeconds = $DrainSeconds
      } -TimeoutSec ([Math]::Max(30, $DrainSeconds + 25))
      if (-not $swRes.ok) {
        throw "Switch failed"
      }
      Invoke-RobocopyMirror $targetApiDir (Join-Path $LiveRoot 'api')
      $global:LASTEXITCODE = 0
    } | Out-Null

    Verify-LiveEndpoints -ExpectedSlot $targetSlot -RequireApiSlotHeader:$false
    $totalWatch.Stop()
    Write-Host ("`n=== ROLLBACK SUCCEEDED in {0:N1}s ===" -f $totalWatch.Elapsed.TotalSeconds) -ForegroundColor Green
    Write-Host "  Active slot: $targetSlot (previous: $activeSlot)" -ForegroundColor Cyan
    Write-Host "  Note: Rollback switches code/UI only; forward database migrations (if any were applied) are not automatically reverted." -ForegroundColor Yellow
    exit 0
  }

  # Mode 3: Normal Blue-Green Deploy
  $rawTargets = @($Targets | ForEach-Object { $_.ToLower().Split(',', [System.StringSplitOptions]::RemoveEmptyEntries) } | ForEach-Object { $_.Trim() })
  $targetsLabel = ($rawTargets -join ',')
  $doWeb = ($rawTargets -contains 'all') -or ($rawTargets -contains 'web')
  $doApi = ($rawTargets -contains 'all') -or ($rawTargets -contains 'api') -or ($rawTargets -contains 'server')
  $doDesktop = ($rawTargets -contains 'all') -or ($rawTargets -contains 'desktop')

  if (-not ($doWeb -or $doApi -or $doDesktop)) {
    throw "No valid targets specified in '$Targets'. Use: all, web, api, server, desktop."
  }

  Write-Host "LedgerWorks Blue-Green Live Deploy" -ForegroundColor Yellow
  Write-Host "  Repo:    $RepoRoot"
  Write-Host "  Live:    $LiveRoot"
  Write-Host "  Targets: web=$doWeb api=$doApi desktop=$doDesktop"

  # 1. Parallel typecheck + test + build via Turborepo (scoped to requested targets)
  $turboTasks = if ($SkipTests) { @('typecheck', 'build') } else { @('typecheck', 'test', 'build') }
  $turboArgs = @('turbo', 'run') + $turboTasks
  if (-not ($doWeb -and $doApi -and $doDesktop)) {
    if ($doWeb)     { $turboArgs += '--filter=@ledgerworks/web...' }
    if ($doApi)     { $turboArgs += '--filter=@ledgerworks/server...' }
    if ($doDesktop) { $turboArgs += '--filter=@ledgerworks/desktop...' }
  }

  Invoke-Checked "Turborepo ($($turboTasks -join ', '))" {
    & pnpm @turboArgs
  } | Out-Null

  $expectedSlot = ''
  $previousSlot = ''

  if ($doWeb -or $doApi) {
    Ensure-BlueGreenSupervisor

    $statusBefore = Invoke-ControlApi -Method 'GET' -Path '/status' -TimeoutSec 5
    $activeSlot = [string]$statusBefore.active
    $targetSlot = if ($Slot) { $Slot } elseif ($activeSlot -eq 'blue') { 'green' } else { 'blue' }
    if ($targetSlot -eq $activeSlot) {
      throw "Cannot deploy to currently active slot '$targetSlot'. Omit -Slot or specify the inactive slot."
    }
    $targetPort = [int]$statusBefore.ports.$targetSlot
    $expectedSlot = $targetSlot
    $previousSlot = $activeSlot

    Write-Host "  Active slot: $activeSlot (port $($statusBefore.ports.$activeSlot)) -> Staging slot: $targetSlot (port $targetPort)" -ForegroundColor Cyan

    # 2. Check if DB migrations changed relative to active slot (auto-backup before applying)
    $migrationsChanged = $false
    if ($doApi) {
      $srcMig = Join-Path $RepoRoot 'packages\db\migrations'
      $activeMig = Join-Path $LiveRoot "slots\$activeSlot\api\migrations"
      if (-not (Test-Path $activeMig)) {
        $activeMig = Join-Path $LiveRoot 'api\migrations'
      }
      $migrationsChanged = Compare-DirectoryTrees $srcMig $activeMig
    }

    if ($Backup -or $migrationsChanged) {
      $reason = if ($migrationsChanged) { 'DB migrations changed' } else { '-Backup requested' }
      Invoke-Checked "Backup live server ($reason)" {
        & cmd.exe /c (Join-Path $LiveRoot 'backup-now.cmd')
      } | Out-Null
    }

    # 3. Ensure inactive target slot is stopped and stage artifacts into it
    $targetWebDir = Join-Path $LiveRoot "slots\$targetSlot\web"
    $targetApiDir = Join-Path $LiveRoot "slots\$targetSlot\api"
    $activeWebDir = Join-Path $LiveRoot "slots\$activeSlot\web"
    $activeApiDir = Join-Path $LiveRoot "slots\$activeSlot\api"

    Invoke-Checked "Stage slot '$targetSlot' (active '$activeSlot' stays online)" {
      Invoke-ControlApi -Method 'POST' -Path "/slots/$targetSlot/stop" -TimeoutSec 20 | Out-Null

      if ($doWeb) {
        Invoke-RobocopyMirror (Join-Path $RepoRoot 'apps\web\dist') $targetWebDir
      } else {
        Invoke-RobocopyMirror $activeWebDir $targetWebDir
      }

      if ($doApi) {
        Invoke-RobocopyMirror (Join-Path $RepoRoot 'apps\server\dist') (Join-Path $targetApiDir 'dist')
        Invoke-RobocopyMirror (Join-Path $RepoRoot 'packages\db\migrations') (Join-Path $targetApiDir 'migrations')
        [System.IO.File]::WriteAllText((Join-Path $targetApiDir 'package.json'), (Get-SlotRuntimePackageJson), [System.Text.UTF8Encoding]::new($false))
      } else {
        Invoke-RobocopyMirror $activeApiDir $targetApiDir
      }
      $global:LASTEXITCODE = 0
    } | Out-Null

    # 4. Run database migrations if changed
    if ($doApi -and $migrationsChanged) {
      Invoke-Checked "Run database migrations from slot '$targetSlot'" {
        Invoke-DbMigrations $targetApiDir
        $global:LASTEXITCODE = 0
      } | Out-Null
    }

    # 5. Start inactive slot & verify health directly before cutting over Caddy
    Invoke-Checked "Start & smoke-check slot '$targetSlot' on 127.0.0.1:$targetPort" {
      if (-not (Test-Path (Join-Path $targetWebDir 'index.html'))) {
        throw "Staged web missing $targetWebDir\index.html"
      }
      try {
        Invoke-ControlApi -Method 'POST' -Path "/slots/$targetSlot/start" -TimeoutSec 40 | Out-Null
        $slotRes = Invoke-WebRequest -Uri "http://127.0.0.1:$targetPort/health" -UseBasicParsing -TimeoutSec 5
        if ($slotRes.StatusCode -ne 200) {
          throw "Slot '$targetSlot' returned HTTP $($slotRes.StatusCode)"
        }
        $slotJson = $slotRes.Content | ConvertFrom-Json
        if ($slotJson.status -ne 'ok' -or $slotJson.services.database.status -ne 'healthy' -or $slotJson.services.storage.status -ne 'healthy') {
          throw "Slot '$targetSlot' reported unhealthy services: $($slotRes.Content)"
        }
        $slotHdr = Get-HeaderFirstValue $slotRes.Headers 'X-LedgerWorks-Slot'
        if ($doApi -and $slotHdr -ne $targetSlot) {
          throw "Expected X-LedgerWorks-Slot '$targetSlot' on :$targetPort/health, got '$slotHdr'"
        }
      } catch {
        try { Invoke-ControlApi -Method 'POST' -Path "/slots/$targetSlot/stop" -TimeoutSec 15 | Out-Null } catch {}
        $slotLog = Join-Path $LiveRoot "logs\api-$targetSlot.log"
        if (Test-Path $slotLog) {
          Write-Host "--- Last 25 lines of logs\api-$targetSlot.log ---" -ForegroundColor Red
          Get-Content $slotLog -Tail 25
        }
        throw
      }
      $global:LASTEXITCODE = 0
    } | Out-Null

    # 6. Atomic zero-downtime Caddy reload + drain old slot
    $gitSha = ''
    try {
      $gitSha = (& git rev-parse --short HEAD 2>$null).Trim()
    } catch {}
    $global:LASTEXITCODE = 0
    $desktopVer = ''
    try {
      $pkgJson = Get-Content (Join-Path $RepoRoot 'apps\desktop\package.json') -Raw | ConvertFrom-Json
      $desktopVer = [string]$pkgJson.version
    } catch {}

    Invoke-Checked "Cutover Caddy: $activeSlot -> $targetSlot (zero-downtime reload, drain ${DrainSeconds}s)" {
      $swRes = Invoke-ControlApi -Method 'POST' -Path '/switch' -Body @{
        target       = $targetSlot
        keepStandby  = [bool]$KeepStandby
        drainSeconds = $DrainSeconds
        release      = @{
          gitSha     = $gitSha
          appVersion = $desktopVer
          targets    = $targetsLabel
          deployedAt = (Get-Date).ToUniversalTime().ToString('o')
        }
      } -TimeoutSec ([Math]::Max(30, $DrainSeconds + 25))
      if (-not $swRes.ok) {
        throw "Slot switch to '$targetSlot' failed"
      }
      # Keep server\api mirrored to active slot for backup-run.mjs / restore-verify.mjs / create-owner.ps1
      Invoke-RobocopyMirror $targetApiDir (Join-Path $LiveRoot 'api')
      $global:LASTEXITCODE = 0
    } | Out-Null
  }

  # 7. Build & Publish Desktop Windows NSIS Installer
  if ($doDesktop) {
    $desktopPkgPath = Join-Path $RepoRoot 'apps\desktop\package.json'
    if (-not $NoBump) {
      $pkgRaw = (Get-Content $desktopPkgPath -Raw).TrimStart([char]0xFEFF)
      if ($pkgRaw -match '"version"\s*:\s*"(\d+)\.(\d+)\.(\d+)"') {
        $newVer = "$($Matches[1]).$($Matches[2]).$([int]$Matches[3] + 1)"
        $pkgRaw = $pkgRaw -replace '"version"\s*:\s*"\d+\.\d+\.\d+"', "`"version`": `"$newVer`""
        [System.IO.File]::WriteAllText($desktopPkgPath, $pkgRaw, [System.Text.UTF8Encoding]::new($false))
        Write-Host "`n==> Bumped Desktop version to $newVer" -ForegroundColor Cyan
      }
    }

    Invoke-Checked "Package Windows Desktop NSIS installer" {
      if (-not $env:CSC_LINK -and -not $env:WIN_CSC_LINK) {
        $env:LEDGERWORKS_ALLOW_UNSIGNED = '1'
      }
      & pnpm --filter @ledgerworks/desktop package:win
    } | Out-Null

    Invoke-Checked "Publish Desktop auto-update artifacts -> server\updates" {
      $distInst = Join-Path $RepoRoot 'apps\desktop\dist-installer'
      $updatesDir = Join-Path $LiveRoot 'updates'
      New-Item -ItemType Directory -Force -Path $updatesDir | Out-Null
      Copy-Item -Force (Join-Path $distInst 'latest.yml') $updatesDir
      Copy-Item -Force (Join-Path $distInst 'LedgerWorks-Setup-*.exe') $updatesDir
      Copy-Item -Force (Join-Path $distInst 'LedgerWorks-Setup-*.exe.blockmap') $updatesDir
      $global:LASTEXITCODE = 0
    } | Out-Null

    Invoke-Checked "Auto-upgrade locally installed LedgerWorks Desktop app" {
      $builtPkg = Get-Content $desktopPkgPath -Raw | ConvertFrom-Json
      $builtVer = [string]$builtPkg.version
      $setupExe = Join-Path (Join-Path $LiveRoot 'updates') "LedgerWorks-Setup-$builtVer.exe"
      $installedExe = Join-Path (Join-Path $env:LOCALAPPDATA 'Programs\LedgerWorks') 'LedgerWorks.exe'

      if (-not (Test-Path $setupExe)) {
        throw "Published Desktop installer not found at $setupExe"
      }

      $wasRunning = @(Get-Process -Name 'LedgerWorks' -ErrorAction SilentlyContinue).Count -gt 0
      if ($wasRunning) {
        Get-Process -Name 'LedgerWorks' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 1
      }

      $installerArgs = @('--updated', '/S')
      if ($wasRunning) {
        $installerArgs += '--force-run'
      }

      $proc = Start-Process -FilePath $setupExe -ArgumentList $installerArgs -Wait -PassThru
      if ($proc.ExitCode -ne 0) {
        throw "Desktop silent upgrade exited with code $($proc.ExitCode)"
      }

      if (-not (Test-Path $installedExe)) {
        throw "Expected installed LedgerWorks.exe at $installedExe after upgrade"
      }

      $actualVer = [string](Get-Item $installedExe).VersionInfo.ProductVersion
      if (-not $actualVer.StartsWith($builtVer)) {
        throw "Installed Desktop version mismatch: expected $builtVer*, got $actualVer"
      }

      Write-Host "    Installed Desktop: v$actualVer ($installedExe)"
      $global:LASTEXITCODE = 0
    } | Out-Null
  }

  # 8. Live Verification
  Verify-LiveEndpoints -ExpectedSlot $expectedSlot -RequireApiSlotHeader:$doApi

  $totalWatch.Stop()
  Write-Host ("`n=== DEPLOY SUCCEEDED in {0:N1}s ===" -f $totalWatch.Elapsed.TotalSeconds) -ForegroundColor Green
  if ($expectedSlot) {
    Write-Host "  Active slot: $expectedSlot (previous: $previousSlot)" -ForegroundColor Cyan
    Write-Host "  Rollback:    deploy-live -Rollback" -ForegroundColor Cyan
  }
} finally {
  Pop-Location
}
