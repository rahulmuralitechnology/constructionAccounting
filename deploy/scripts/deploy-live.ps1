[CmdletBinding()]
param(
  [string]$Targets = 'all',
  [switch]$SkipTests,
  [switch]$Backup,
  [switch]$NoBump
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

# Parse targets (accepts 'all' or comma-separated web,api,desktop,server)
$rawTargets = $Targets.ToLower().Split(',', [System.StringSplitOptions]::RemoveEmptyEntries) | ForEach-Object { $_.Trim() }
$doWeb = ($rawTargets -contains 'all') -or ($rawTargets -contains 'web')
$doApi = ($rawTargets -contains 'all') -or ($rawTargets -contains 'api') -or ($rawTargets -contains 'server')
$doDesktop = ($rawTargets -contains 'all') -or ($rawTargets -contains 'desktop')

if (-not ($doWeb -or $doApi -or $doDesktop)) {
  throw "No valid targets specified in '$Targets'. Use: all, web, api, server, desktop."
}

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

function Test-HttpOk {
  param([string]$Url, [int]$TimeoutSec = 5)
  try {
    $res = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec $TimeoutSec
    return ($res.StatusCode -eq 200)
  } catch {
    return $false
  }
}

Push-Location $RepoRoot
try {
  Write-Host "LedgerWorks Fast Live Deploy" -ForegroundColor Yellow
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

  # 2. Check if DB migrations changed (auto-backup before applying new migrations)
  $migrationsChanged = $false
  if ($doApi) {
    $srcMig = Join-Path $RepoRoot 'packages\db\migrations'
    $dstMig = Join-Path $LiveRoot 'api\migrations'
    if (Test-Path $srcMig) {
      $srcFiles = Get-ChildItem -Path $srcMig -File -Recurse | Sort-Object FullName
      $dstFiles = if (Test-Path $dstMig) { Get-ChildItem -Path $dstMig -File -Recurse | Sort-Object FullName } else { @() }
      if ($srcFiles.Count -ne $dstFiles.Count) {
        $migrationsChanged = $true
      } else {
        for ($i = 0; $i -lt $srcFiles.Count; $i++) {
          if ((Get-FileHash $srcFiles[$i].FullName).Hash -ne (Get-FileHash $dstFiles[$i].FullName).Hash) {
            $migrationsChanged = $true
            break
          }
        }
      }
    }
  }

  if ($Backup -or $migrationsChanged) {
    $reason = if ($migrationsChanged) { 'DB migrations changed' } else { '-Backup requested' }
    Invoke-Checked "Backup live server ($reason)" {
      & cmd.exe /c (Join-Path $LiveRoot 'backup-now.cmd')
    } | Out-Null
  }

  # 3. Deploy Web App (hot-swap static files, zero downtime)
  if ($doWeb) {
    Invoke-Checked "Deploy Web App (hot-swap -> server\web)" {
      Invoke-RobocopyMirror (Join-Path $RepoRoot 'apps\web\dist') (Join-Path $LiveRoot 'web')
    } | Out-Null
  }

  # 4. Deploy API / Server (hot-swap API only; Postgres, SeaweedFS & Caddy stay running)
  if ($doApi) {
    Invoke-Checked "Deploy API + Migrations (API-only restart)" {
      $apiProcs = Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -like '*LedgerWorks\server\api*' }
      foreach ($p in $apiProcs) {
        Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
      }
      Start-Sleep -Milliseconds 500

      Invoke-RobocopyMirror (Join-Path $RepoRoot 'apps\server\dist') (Join-Path $LiveRoot 'api\dist')
      Invoke-RobocopyMirror (Join-Path $RepoRoot 'packages\db\migrations') (Join-Path $LiveRoot 'api\migrations')

      # Ensure supervisor is running (if it was running, it auto-respawns API in ~3s)
      $supRunning = Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -like '*LedgerWorks\server\run-server.mjs*' }
      if (-not $supRunning) {
        Write-Host "    Supervisor not running; starting LedgerWorks-Server task..."
        & schtasks.exe /Run /TN 'LedgerWorks-Server' 2>$null | Out-Null
        if ($LASTEXITCODE -ne 0) {
          Start-Process wscript.exe -ArgumentList (Join-Path $LiveRoot 'start-server.vbs')
        }
        $global:LASTEXITCODE = 0
      }

      # Wait up to 30s for API health
      $healthy = $false
      for ($i = 0; $i -lt 30; $i++) {
        if (Test-HttpOk 'http://127.0.0.1:8080/api/health' 2) {
          $healthy = $true
          break
        }
        Start-Sleep -Seconds 1
      }
      if (-not $healthy) {
        $apiLog = Join-Path $LiveRoot 'logs\api.log'
        if (Test-Path $apiLog) {
          Write-Host "--- Last 25 lines of logs\api.log ---" -ForegroundColor Red
          Get-Content $apiLog -Tail 25
        }
        throw "API failed to become healthy at http://127.0.0.1:8080/api/health within 30s"
      }
      $global:LASTEXITCODE = 0
    } | Out-Null
  }

  # 5. Build & Publish Desktop Windows NSIS Installer
  if ($doDesktop) {
    $desktopPkgPath = Join-Path $RepoRoot 'apps\desktop\package.json'
    if (-not $NoBump) {
      $pkgRaw = Get-Content $desktopPkgPath -Raw
      if ($pkgRaw -match '"version"\s*:\s*"(\d+)\.(\d+)\.(\d+)"') {
        $newVer = "$($Matches[1]).$($Matches[2]).$([int]$Matches[3] + 1)"
        $pkgRaw = $pkgRaw -replace '"version"\s*:\s*"\d+\.\d+\.\d+"', "`"version`": `"$newVer`""
        [System.IO.File]::WriteAllText($desktopPkgPath, $pkgRaw, (New-Object System.Text.UTF8Encoding($false)))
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
  }

  # 6. Live Verification
  Invoke-Checked "Verify live endpoints" {
    $apiHealth = Invoke-RestMethod -Uri 'http://127.0.0.1:8080/api/health' -TimeoutSec 5
    Write-Host ("    API Health:  " + ($apiHealth | ConvertTo-Json -Compress))
    $webRes = Invoke-WebRequest -Uri 'http://127.0.0.1:8080/' -UseBasicParsing -TimeoutSec 5
    Write-Host ("    Web Local:   HTTP " + $webRes.StatusCode)
    $pubRes = Invoke-WebRequest -Uri 'https://ledgerworks.tail1a01a7.ts.net/' -UseBasicParsing -TimeoutSec 8
    Write-Host ("    Web Public:  HTTP " + $pubRes.StatusCode + " (https://ledgerworks.tail1a01a7.ts.net/)")
    $latestYml = (Invoke-WebRequest -Uri 'http://127.0.0.1:8080/updates/latest.yml' -UseBasicParsing -TimeoutSec 5).Content
    $verLine = ($latestYml -split "`n" | Where-Object { $_ -match '^version:' } | Select-Object -First 1).Trim()
    Write-Host ("    Desktop:     " + $verLine)
    $global:LASTEXITCODE = 0
  } | Out-Null

  $totalWatch.Stop()
  Write-Host ("`n=== DEPLOY SUCCEEDED in {0:N1}s ===" -f $totalWatch.Elapsed.TotalSeconds) -ForegroundColor Green
} finally {
  Pop-Location
}
