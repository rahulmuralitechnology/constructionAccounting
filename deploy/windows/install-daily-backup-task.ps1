# Registers the LedgerWorks-DailyBackup Windows Scheduled Task so LedgerWorks
# backs up the live DB, SeaweedFS storage, .env, and complete git repo & code:
#   1. Automatically whenever the user logs into Windows
#   2. Automatically every 15 minutes check while live (runs local daily backup & Git catch-up whenever connected to internet)

$ErrorActionPreference = 'Stop'
$taskName = 'LedgerWorks-DailyBackup'
$serverRoot = 'C:\Users\User\AppData\Local\LedgerWorks\server'
$nodeExe = 'C:\Program Files\nodejs\node.exe'
$scriptPath = Join-Path $serverRoot 'backup-run.mjs'
$userId = "$env:COMPUTERNAME\User"

$action = New-ScheduledTaskAction `
  -Execute $nodeExe `
  -Argument "`"$scriptPath`" --if-due" `
  -WorkingDirectory $serverRoot

$triggerLogon = New-ScheduledTaskTrigger -AtLogOn -User $userId
$triggerLogon.Delay = 'PT15S'

$triggerHourly = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(5) `
  -RepetitionInterval (New-TimeSpan -Minutes 15) `
  -RepetitionDuration (New-TimeSpan -Days 3650)

$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Hours 1) `
  -Hidden

$principal = New-ScheduledTaskPrincipal `
  -UserId $userId `
  -LogonType Interactive `
  -RunLevel Limited

Register-ScheduledTask `
  -TaskName $taskName `
  -Description 'Daily encrypted LedgerWorks backup of PostgreSQL DB, storage attachments, .env, and complete git repository/code (on logon and after every 24h live).' `
  -Action $action `
  -Trigger @($triggerLogon, $triggerHourly) `
  -Settings $settings `
  -Principal $principal `
  -Force | Out-Null

Write-Output "REGISTERED_TASK=$taskName"
Get-ScheduledTask -TaskName $taskName | Select-Object TaskName, State, TaskPath | Format-Table -AutoSize
