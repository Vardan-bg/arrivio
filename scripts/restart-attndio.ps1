<#
.SYNOPSIS
Restarts attnd.io, then follows the service logs live with a command panel one key away.
.EXAMPLE
.\scripts\restart-attndio.ps1 -Target frontend
.EXAMPLE
.\scripts\restart-attndio.ps1 -NoInteractive
#>
param(
    # backend/frontend are internal foreground workers; use Target to select a restart.
    [ValidateSet('restart', 'backend', 'frontend')][string]$Mode = 'restart',
    [ValidateSet('both', 'backend', 'frontend')][string]$Target = 'both',
    [switch]$NoInteractive,
    # Default: the real-host dev stack (attnd.io in the browser + Tailscale
    # phone). Use -RealHost:$false for the legacy localhost-only restart panel.
    [bool]$RealHost = $true
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$logRoot = Join-Path $projectRoot '.tmp'
New-Item -ItemType Directory -Path $logRoot -Force | Out-Null
. (Join-Path $PSScriptRoot 'lib/local-supabase.ps1')
. (Join-Path $PSScriptRoot 'lib/restart-console.ps1')
Set-Location -LiteralPath $projectRoot
$npmCommand = (Get-Command npm.cmd -ErrorAction Stop).Source

if ($Mode -eq 'restart' -and $RealHost -and $Target -eq 'both') {
    # One command for the full dev stack: Supabase, Fastify, Metro and the HTTPS
    # edge for attnd.io + the Tailscale phone host. It prints URLs and a QR.
    & $npmCommand run dev:host:tls
    exit $LASTEXITCODE
}

if ($Mode -eq 'backend') {
    & $npmCommand run backend:dev
    exit $LASTEXITCODE
}
if ($Mode -eq 'frontend') {
    # CI mode disables Metro file watching and Fast Refresh.
    Remove-Item Env:CI -ErrorAction SilentlyContinue
    # Explicit native target: opening web must not select Expo Go for a dev build.
    & $npmCommand run start:client -- --web --lan --port 8092 --clear
    exit $LASTEXITCODE
}

function Restart-AttndioServers {
    param([ValidateSet('both', 'backend', 'frontend')][string]$Target)
    $services = @(Get-AttndioServices $Target)
    $ports = @($services | ForEach-Object { $_.Port })
    Write-Host "`n[1/4] Checking environment ($Target)..." -ForegroundColor Cyan
    # Validate the existing data plane before interrupting running servers.
    & node scripts/switch-env.mjs check
    if ($LASTEXITCODE -ne 0) { throw 'Environment check failed; no servers were stopped.' }

    # /health only proves Fastify is alive; it does not touch Postgres.
    # Bring up the local stack before interrupting otherwise working servers.
    if (Test-Path -LiteralPath (Join-Path $projectRoot 'backend/.env.local')) {
        $previousErrorAction = $ErrorActionPreference
        try {
            $ErrorActionPreference = 'Continue'
            & docker info --format '{{.ServerVersion}}' *> (Join-Path $logRoot 'docker-start.log')
            $dockerExitCode = $LASTEXITCODE
        } finally { $ErrorActionPreference = $previousErrorAction }
        if ($dockerExitCode -ne 0) {
            throw 'Local data plane requires Docker Desktop. Start Docker Desktop, wait until its engine is ready, then rerun this script. No servers were stopped.'
        }
        $configText = Get-Content -LiteralPath (Join-Path $projectRoot 'supabase/config.toml') -Raw
        if ($configText -notmatch '(?m)^project_id\s*=\s*"([A-Za-z0-9_-]+)"') {
            throw 'Cannot resolve local Supabase project_id. No servers were stopped.'
        }
        $databaseContainer = 'supabase_db_' + $Matches[1]
        $startLog = Join-Path $logRoot 'supabase-start.log'
        Wait-LocalSupabaseReady -Start {
            & $npmCommand exec -- supabase start *> $startLog
        } -Probe {
            # Confirm SQL readiness, not only a running container or Fastify /health.
            & docker exec $databaseContainer pg_isready -U postgres *> $null
            if ($LASTEXITCODE -ne 0) { return $false }
            # CLI status checks the rest of the stack; discard its credential output.
            & $npmCommand exec -- supabase status *> $null
            return ($LASTEXITCODE -eq 0)
        } -LogPath $startLog

    }

    Write-Host '[2/4] Stopping selected servers...' -ForegroundColor Cyan
    $processes = @(Get-CimInstance Win32_Process -ErrorAction Stop)
    $projectPattern = [regex]::Escape($projectRoot)
    $serverPattern = '(?i)(expo.*\bstart\b|metro.*\bserve\b|(?:src|dist)[\\/]server\.(?:ts|js)|attendance-preview-server|seo-admin-preview|static-server|serve-dist|http-server)'
    if ($Target -eq 'backend') { $serverPattern = '(?i)((?:src|dist)[\\/]server\.(?:ts|js)|attendance-preview-server)' }
    if ($Target -eq 'frontend') { $serverPattern = '(?i)(expo.*\bstart\b|metro.*\bserve\b|seo-admin-preview|static-server|serve-dist|http-server)' }
    function Test-AttndioServer($Process, [int[]]$ListeningPorts) {
        if ($Process.Name -ne 'node.exe') { return $false }
        # tsx may pass file:///D:/... URLs; npm may pass only relative script paths.
        $command = ([string]$Process.CommandLine).Replace('/', '\')
        if ($command -match $projectPattern -and $command -match $serverPattern) { return $true }
        if (3000 -in $ports -and 3000 -in $ListeningPorts -and $command -match '(?i)((?:src|dist)\\server\.(?:ts|js)|attendance-preview-server)') { return $true }
        if (8092 -in $ports -and 8092 -in $ListeningPorts -and $command -match '(?i)expo.*\bstart\b') { return $true }
        return $false
    }
    $serverListeners = @(Get-NetTCPConnection -State Listen -ErrorAction Stop |
        Where-Object { $_.LocalPort -in $ports })
    $targets = @{}
    foreach ($process in $processes) {
        $ownedPorts = @($serverListeners | Where-Object OwningProcess -eq $process.ProcessId | Select-Object -ExpandProperty LocalPort)
        if (Test-AttndioServer $process $ownedPorts) {
            $targets[[int]$process.ProcessId] = $true
        }
    }
    # Include the npm/node wrappers for matched servers, but never their terminals.
    do {
        $changed = $false
        foreach ($process in $processes) {
            if ($targets.ContainsKey([int]$process.ProcessId)) {
                $parent = $processes | Where-Object ProcessId -eq $process.ParentProcessId | Select-Object -First 1
                if ($parent -and $parent.Name -eq 'node.exe' -and -not $targets.ContainsKey([int]$parent.ProcessId)) {
                    $targets[[int]$parent.ProcessId] = $true
                    $changed = $true
                }
            }
            if ($targets.ContainsKey([int]$process.ParentProcessId) -and -not $targets.ContainsKey([int]$process.ProcessId)) {
                $targets[[int]$process.ProcessId] = $true
                $changed = $true
            }
        }
    } while ($changed)

    foreach ($serverProcessId in @($targets.Keys)) {
        $process = $processes | Where-Object ProcessId -eq $serverProcessId | Select-Object -First 1
        Write-Host "Stopping attnd.io server process $serverProcessId ($($process.Name))"
        Stop-Process -Id $serverProcessId -Force -ErrorAction SilentlyContinue
    }
    Start-Sleep -Seconds 1

    # Refuse to start duplicates if an unmatched process still owns either port.
    foreach ($port in $ports) {
        $listeners = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
        if ($listeners.Count -gt 0) {
            foreach ($listener in $listeners) {
                $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
                Write-Host "Unrecognized listener: PID $($owner.ProcessId), $($owner.Name)"
                Write-Host $owner.CommandLine
            }
            throw "Port $port is still occupied by PID(s) $($listeners.OwningProcess -join ', '). No new servers were started."
        }
    }

    Write-Host '[3/4] Launching selected servers (logs in .tmp)...' -ForegroundColor Cyan
    $shellPath = (Get-Process -Id $PID).Path
    $started = @{}
    foreach ($service in $services) {
        $started[$service.Name] = Start-AttndioService -Role $service.Name -ShellPath $shellPath `
            -ScriptPath $PSCommandPath -ProjectRoot $projectRoot -LogRoot $logRoot
    }
    Write-Host '[4/4] Waiting for HTTP readiness...' -ForegroundColor Cyan
    if (-not (Wait-AttndioServices -Services $services -Processes $started -LogRoot $logRoot)) {
        throw 'Startup is incomplete. See the logs above or use the panel to retry.'
    }
    if ($Target -ne 'backend') {
        Write-Host 'Open http://localhost:8092/en' -ForegroundColor Green
        Write-Host 'Phone development build: connect to http://pc.tail45dfdb.ts.net:8092 (Tailscale must be connected on both devices).'
    }
    Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
        Where-Object { $_.LocalPort -in $ports } |
        Select-Object LocalAddress, LocalPort, OwningProcess | Format-Table -AutoSize
}

$interactive = -not $NoInteractive -and (Test-AttndioInteractive)
try {
    Restart-AttndioServers $Target
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    if (-not $interactive) { exit 1 }
}
if ($interactive) {
    $restart = { param($selected) Restart-AttndioServers $selected }
    $view = $Target
    $panel = $false
    while ($true) {
        # Live logs are the default surface; the command panel stays one key away.
        $action = if ($panel) {
            Show-AttndioDashboard -LogRoot $logRoot -Restart $restart
        } else {
            Show-AttndioLogLive -Target $view -LogRoot $logRoot -Restart $restart
        }
        if ($action -eq 'panel') { $panel = $true } elseif ($action -eq 'follow') { $panel = $false } else { break }
    }
}
Write-Host 'Panel closed. Servers keep running; this console is free for commands.' -ForegroundColor Cyan
