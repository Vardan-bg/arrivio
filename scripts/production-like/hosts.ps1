# Windows hosts entries for the local production-like rehearsal.
#
# Maps the production hostnames to 127.0.0.1 so the browser and Node clients
# exercise the real HTTPS origins instead of localhost:port. Changes are a
# single marked block and are fully reversible:
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/production-like/hosts.ps1 setup
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/production-like/hosts.ps1 status
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/production-like/hosts.ps1 teardown
#
# The setup/teardown commands modify
# C:\Windows\System32\drivers\etc\hosts and therefore need elevation; the script
# asks for it with the standard Windows UAC prompt. `-NoElevate` skips the
# re-launch (audit/debug only). Only the marked block is touched; no other
# hosts entry is changed.

param(
  [ValidateSet('setup', 'teardown', 'status')]
  [string]$Action = 'status',
  [switch]$NoElevate
)

$ErrorActionPreference = 'Stop'

$HostsPath = Join-Path $env:SystemRoot 'System32\drivers\etc\hosts'
$MarkerStart = '# >>> attnd.io production rehearsal >>>'
$MarkerEnd = '# <<< attnd.io production rehearsal <<<'
$Entries = @(
  '127.0.0.1 attnd.io',
  '127.0.0.1 www.attnd.io',
  '127.0.0.1 api.attnd.io',
  '127.0.0.1 supabase.attnd.io'
)
$RepoNames = @('attnd.io', 'www.attnd.io', 'api.attnd.io', 'supabase.attnd.io')
$BackupDir = Join-Path (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path '.tmp\production-like'
$BackupPath = Join-Path $BackupDir 'hosts.backup'

function Test-Admin {
  ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator
  )
}

function Get-BlockPattern {
  '(?ms)^' + [regex]::Escape($MarkerStart) + '\r?\n.*?^' + [regex]::Escape($MarkerEnd) + '\r?\n?'
}

function Remove-Block([string]$Content) {
  if (-not $Content) { return '' }
  [regex]::Replace($Content, (Get-BlockPattern), '')
}

function Show-Status {
  $content = if (Test-Path $HostsPath) { Get-Content -LiteralPath $HostsPath -Raw } else { '' }
  $present = $content -and $content.Contains($MarkerStart)
  Write-Host "hosts file     : $HostsPath"
  Write-Host "rehearsal block: $(if ($present) { 'present' } else { 'absent' })"
  Write-Host "backup         : $BackupPath $(if (Test-Path $BackupPath) { '[present]' } else { '[not created]' })"
  foreach ($name in $RepoNames) {
    try {
      $addresses = [System.Net.Dns]::GetHostAddresses($name) | ForEach-Object { $_.IPAddressToString }
      Write-Host ("  {0,-20} -> {1}" -f $name, ($addresses -join ', '))
    } catch {
      Write-Host ("  {0,-20} -> (unresolved)" -f $name)
    }
  }
}

if ($Action -eq 'status') {
  Show-Status
  exit 0
}

if (-not (Test-Admin)) {
  if ($NoElevate) {
    Write-Error 'Administrator rights are required to edit the hosts file. Run from an elevated PowerShell.'
    exit 1
  }
  Write-Host 'Requesting administrator rights for the hosts file...'
  $quoted = '"' + $PSCommandPath + '"'
  $arguments = "-NoProfile -ExecutionPolicy Bypass -File $quoted $Action -NoElevate"
  try {
    Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $arguments -Wait
  } catch {
    Write-Error "Elevation was cancelled or failed: $($_.Exception.Message)"
    exit 1
  }
  exit 0
}

if (-not (Test-Path $BackupDir)) {
  New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
}

$content = if (Test-Path $HostsPath) { Get-Content -LiteralPath $HostsPath -Raw } else { '' }
$cleaned = Remove-Block $content

if ($Action -eq 'setup') {
  if (-not (Test-Path $BackupPath)) {
    Copy-Item -LiteralPath $HostsPath -Destination $BackupPath -Force
    Write-Host "Original hosts file backed up to $BackupPath"
  }
  $block = "$MarkerStart`r`n$($Entries -join "`r`n")`r`n$MarkerEnd`r`n"
  $next = $cleaned.TrimEnd() + "`r`n`r`n" + $block
  Set-Content -LiteralPath $HostsPath -Value $next -Encoding Ascii
  ipconfig /flushdns | Out-Null
  Write-Host 'Production hostnames now point at 127.0.0.1.'
  Show-Status
  exit 0
}

# teardown
Set-Content -LiteralPath $HostsPath -Value $cleaned -Encoding Ascii
ipconfig /flushdns | Out-Null
Write-Host 'Removed the production rehearsal block from the hosts file.'
Show-Status
