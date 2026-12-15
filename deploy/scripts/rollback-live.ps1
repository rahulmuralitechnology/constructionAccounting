[CmdletBinding()]
param(
  [switch]$KeepStandby,
  [int]$DrainSeconds = 5,
  [ValidateSet('', 'blue', 'green')][string]$Slot = ''
)

$ErrorActionPreference = 'Stop'

$deployScript = Join-Path $PSScriptRoot 'deploy-live.ps1'
& $deployScript -Rollback -KeepStandby:$KeepStandby -DrainSeconds $DrainSeconds -Slot $Slot
exit $LASTEXITCODE
