#!/usr/bin/env pwsh
<#
.SYNOPSIS
  Reports the locally running frontend host and port(s).

.DESCRIPTION
  Probes the usual web ports directly (this box's netstat can under-report
  sockets owned by a process in another session), then resolves the owning
  process when possible. Also reports the Fastify API on :3001.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/check-frontend-port.ps1
#>
[CmdletBinding()]
param(
  [int[]] $Ports = @(443, 8443, 80, 8080, 8081, 8082, 8083, 4173, 5173, 19000, 19006)
)

$ErrorActionPreference = 'SilentlyContinue'

function Get-SiteHost {
  foreach ($file in '.env.production.local', '.env.production') {
    if (-not (Test-Path -LiteralPath $file)) { continue }
    $line = Select-String -LiteralPath $file -Pattern '^\s*EXPO_PUBLIC_SITE_URL\s*=\s*(\S+)' |
      Select-Object -First 1
    if ($line) {
      try { return ([uri]$line.Matches[0].Groups[1].Value).Host } catch { }
    }
  }
  'attnd.io'
}

function Get-Owner([int] $Port, [string] $FallbackPattern) {
  $ownerPid = 0

  $conn = Get-NetTCPConnection -LocalPort $Port -ErrorAction SilentlyContinue |
    Select-Object -First 1
  if ($conn) { $ownerPid = [int]$conn.OwningProcess }

  if (-not $ownerPid) {
    $line = netstat -ano -p TCP |
      Select-String ":$Port\s" |
      Where-Object { $_ -match 'LISTENING|CLOSED' } |
      Select-Object -First 1
    if ($line -match ':(\d+)\s+\S+\s+\S+\s+(\d+)\s*$') { $ownerPid = [int]$Matches[2] }
  }

  # netstat may report the socket but not its process; identify the server by
  # its command line instead.
  if (-not $ownerPid -and $FallbackPattern) {
    $proc = Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
      Where-Object { $_.CommandLine -match $FallbackPattern } |
      Select-Object -First 1
    if ($proc) { $ownerPid = [int]$proc.ProcessId }
  }

  if (-not $ownerPid) { return $null }
  $cmd = (Get-CimInstance Win32_Process -Filter "ProcessId=$ownerPid").CommandLine
  [pscustomobject]@{
    PID     = $ownerPid
    Process = (Get-Process -Id $ownerPid -ErrorAction SilentlyContinue).ProcessName
    Command = if ($cmd) { $cmd.Substring(0, [Math]::Min(90, $cmd.Length)) } else { '' }
  }
}

function Test-Port([int] $Port, [string] $HostName) {
  $https = $Port -in 443, 8443
  if ($https) {
    $url = "https://${HostName}:${Port}/"
    $code = & curl.exe -sk --noproxy '*' -o NUL -w '%{http_code}' --max-time 3 `
      --resolve "${HostName}:${Port}:127.0.0.1" $url 2>$null
  } else {
    $url = "http://127.0.0.1:${Port}/"
    $code = & curl.exe -s --noproxy '*' -o NUL -w '%{http_code}' --max-time 3 $url 2>$null
  }
  if (-not $code -or $code -eq '000') { return $null }
  [pscustomobject]@{ Url = $url; Status = "HTTP $code" }
}

$siteHost = Get-SiteHost
$rows = foreach ($port in $Ports) {
  $probe = Test-Port $port $siteHost
  if (-not $probe) { continue }
  $pattern = if ($port -eq 443) { 'production-like[\\/]serve\.mjs' } else { $null }
  $owner = Get-Owner $port $pattern
  [pscustomobject]@{
    URL     = $probe.Url
    Port    = $port
    Status  = $probe.Status
    PID     = if ($owner) { $owner.PID } else { '' }
    Process = if ($owner) { $owner.Process } else { '' }
    Command = if ($owner) { $owner.Command } else { '' }
  }
}

if (-not $rows) {
  Write-Host 'No frontend web server is listening.'
} else {
  $rows | Sort-Object Port | Format-Table -AutoSize -Wrap

  $site = $rows | Where-Object Port -eq 443 | Select-Object -First 1
  if ($site) {
    Write-Host "Frontend host: https://$siteHost  ->  127.0.0.1:443  (production-like edge, pid $($site.PID))"
  } else {
    $candidate = $rows | Where-Object { $_.Port -notin 80, 443 } | Select-Object -First 1
    if ($candidate) { Write-Host "Frontend host: $($candidate.URL)  (pid $($candidate.PID))" }
  }
}

$apiCode = & curl.exe -s --noproxy '*' -o NUL -w '%{http_code}' --max-time 3 http://127.0.0.1:3001/health 2>$null
if ($apiCode -and $apiCode -ne '000') {
  $owner = Get-Owner 3001 'dist[\\/]server\.js|run-backend'
  Write-Host "API backend:   http://127.0.0.1:3001  (pid $($owner.PID), /health HTTP $apiCode)"
}
