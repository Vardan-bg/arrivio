param([ValidateSet('restart', 'backend', 'frontend')][string]$Mode = 'restart')

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$logRoot = Join-Path $projectRoot '.tmp'
New-Item -ItemType Directory -Path $logRoot -Force | Out-Null
. (Join-Path $PSScriptRoot 'lib/local-supabase.ps1')
Set-Location -LiteralPath $projectRoot
$npmCommand = (Get-Command npm.cmd -ErrorAction Stop).Source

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

$processes = @(Get-CimInstance Win32_Process -ErrorAction Stop)
$projectPattern = [regex]::Escape($projectRoot)
$serverPattern = '(?i)(expo.*\bstart\b|metro.*\bserve\b|(?:src|dist)[\\/]server\.(?:ts|js)|attendance-preview-server|seo-admin-preview|static-server|serve-dist|http-server)'
function Test-AttndioServer($Process, [int[]]$ListeningPorts) {
    if ($Process.Name -ne 'node.exe') { return $false }
    # tsx may pass file:///D:/... URLs; npm may pass only relative script paths.
    $command = ([string]$Process.CommandLine).Replace('/', '\')
    if ($command -match $projectPattern -and $command -match $serverPattern) { return $true }
    if (3000 -in $ListeningPorts -and $command -match '(?i)((?:src|dist)\\server\.(?:ts|js)|attendance-preview-server)') { return $true }
    if (8092 -in $ListeningPorts -and $command -match '(?i)expo.*\bstart\b') { return $true }
    return $false
}
$serverListeners = @(Get-NetTCPConnection -State Listen -ErrorAction Stop |
    Where-Object { $_.LocalPort -in @(3000, 8092) })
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
foreach ($port in @(3000, 8092)) {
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

$shellPath = (Get-Process -Id $PID).Path
foreach ($role in @('backend', 'frontend')) {
    Start-Process -FilePath $shellPath -WindowStyle Hidden -WorkingDirectory $projectRoot `
        -ArgumentList @('-NoProfile', '-File', ('"' + $PSCommandPath + '"'), '-Mode', $role) `
        -RedirectStandardOutput (Join-Path $logRoot "$role-restart.log") `
        -RedirectStandardError (Join-Path $logRoot "$role-restart.err.log") | Out-Null
}

Write-Host 'Waiting for backend :3000 and frontend :8092...'
$ready = @{}
$deadline = (Get-Date).AddSeconds(120)
while ((Get-Date) -lt $deadline -and $ready.Count -lt 2) {
    foreach ($entry in @(@{ Name = 'backend'; Url = 'http://127.0.0.1:3000/health' }, @{ Name = 'frontend'; Url = 'http://127.0.0.1:8092/en' })) {
        if ($ready.ContainsKey($entry.Name)) { continue }
        try {
            $response = Invoke-WebRequest -Uri $entry.Url -UseBasicParsing -TimeoutSec 3
            if ($response.StatusCode -eq 200) {
                $ready[$entry.Name] = $true
                Write-Host "$($entry.Name) ready: $($entry.Url)"
            }
        } catch { }
    }
    if ($ready.Count -lt 2) { Start-Sleep -Seconds 1 }
}
if ($ready.Count -lt 2) {
    throw 'Startup is incomplete. Check .tmp/backend-restart*.log and .tmp/frontend-restart*.log.'
} else {
    Write-Host 'Open http://localhost:8092/en/admin/seo'
    Write-Host 'Phone development build: connect to http://pc.tail45dfdb.ts.net:8092 (Tailscale must be connected on both devices).'
}
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
    Where-Object { $_.LocalPort -in @(3000, 8092) } |
    Select-Object LocalAddress, LocalPort, OwningProcess | Format-Table -AutoSize
