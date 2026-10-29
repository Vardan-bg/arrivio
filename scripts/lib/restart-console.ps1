function Get-AttndioServices {
    param([ValidateSet('both', 'backend', 'frontend')][string]$Target = 'both')
    @(
        [pscustomobject]@{ Name = 'backend'; Port = 3000; Url = 'http://127.0.0.1:3000/health'; ProbeUrl = 'http://127.0.0.1:3000/health'; ExpectedContent = $null }
        [pscustomobject]@{ Name = 'frontend'; Port = 8092; Url = 'http://127.0.0.1:8092/en'; ProbeUrl = 'http://127.0.0.1:8092/status'; ExpectedContent = 'packager-status:running' }
    ) | Where-Object { $Target -eq 'both' -or $_.Name -eq $Target }
}

function Test-AttndioInteractive {
    try {
        return ([Environment]::UserInteractive -and -not [Console]::IsInputRedirected -and
            -not [Console]::IsOutputRedirected -and $Host.Name -eq 'ConsoleHost')
    } catch { return $false }
}

function Start-AttndioService {
    param([string]$Role, [string]$ShellPath, [string]$ScriptPath, [string]$ProjectRoot, [string]$LogRoot)
    # Without this, hidden Expo/tsx processes can consume keys in the calling console.
    $inputPath = Join-Path $LogRoot "$Role-restart.stdin"
    [IO.File]::WriteAllText($inputPath, '')
    Start-Process -FilePath $ShellPath -WindowStyle Hidden -WorkingDirectory $ProjectRoot `
        -ArgumentList @('-NoProfile', '-NonInteractive', '-File', ('"' + $ScriptPath + '"'), '-Mode', $Role) `
        -RedirectStandardInput $inputPath `
        -RedirectStandardOutput (Join-Path $LogRoot "$Role-restart.log") `
        -RedirectStandardError (Join-Path $LogRoot "$Role-restart.err.log") -PassThru
}

function Get-AttndioServiceState {
    param($Service, $Process)
    # HTTP download progress would overwrite the dashboard in Windows PowerShell.
    $ProgressPreference = 'SilentlyContinue'
    if ($Process -and $Process.HasExited) { return 'FAILED' }
    try {
        # Metro's status endpoint avoids repeatedly triggering/cancelling a cold page render.
        $response = Invoke-WebRequest -Uri $Service.ProbeUrl -UseBasicParsing -TimeoutSec 2
        # Metro sends no Content-Type; PowerShell can expose the ASCII body as bytes.
        $body = if ($response.Content -is [byte[]]) { [Text.Encoding]::UTF8.GetString($response.Content) } else { [string]$response.Content }
        if ($response.StatusCode -eq 200 -and
            (-not $Service.ExpectedContent -or $body.Trim() -eq $Service.ExpectedContent)) { return 'READY' }
    } catch { }
    return 'DOWN'
}

function Write-AttndioServiceState {
    param($Service, [string]$State)
    $color = switch ($State) { 'READY' { 'Green' }; 'STARTING' { 'Yellow' }; default { 'Red' } }
    $detail = if ($Service.Name -eq 'frontend') { ' (Metro)' } else { '' }
    Write-Host ('  {0,-10} {1,-10} {2}{3}' -f $Service.Name, $State, $Service.Url, $detail) -ForegroundColor $color
}

function Show-AttndioLogs {
    param([string]$Role, [string]$LogRoot)
    foreach ($suffix in @('log', 'err.log')) {
        $path = Join-Path $LogRoot "$Role-restart.$suffix"
        Write-Host "`n--- $path (last 15 lines) ---" -ForegroundColor Cyan
        if (Test-Path -LiteralPath $path) {
            Get-Content -LiteralPath $path -Tail 15 | Out-Host
        } else { Write-Host 'No log yet.' -ForegroundColor DarkGray }
    }
}

function Wait-AttndioServices {
    param([object[]]$Services, [hashtable]$Processes, [string]$LogRoot,
        [ValidateRange(0, 600)][int]$TimeoutSeconds = 120,
        [ValidateRange(0, 10000)][int]$PollMilliseconds = 1000)
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $previous = @{}
    try {
        do {
            $ready = 0
            $failed = $false
            foreach ($service in $Services) {
                $state = Get-AttndioServiceState $service $Processes[$service.Name]
                if ($state -eq 'DOWN') { $state = 'STARTING' }
                if ($state -eq 'READY') { $ready++ }
                if ($state -eq 'FAILED') { $failed = $true }
                if ($previous[$service.Name] -ne $state) {
                    Write-AttndioServiceState $service $state
                    $previous[$service.Name] = $state
                }
            }
            if ($ready -eq $Services.Count) { return $true }
            if ($failed -or $clock.Elapsed.TotalSeconds -ge $TimeoutSeconds) { break }
            $elapsed = [int]$clock.Elapsed.TotalSeconds
            Write-Progress -Activity 'Starting attnd.io' -Status "$ready/$($Services.Count) ready, ${elapsed}s / ${TimeoutSeconds}s" `
                -PercentComplete ([Math]::Min(99, [int](100 * $clock.Elapsed.TotalSeconds / [Math]::Max(1, $TimeoutSeconds))))
            Start-Sleep -Milliseconds $PollMilliseconds
        } while ($true)
    } finally { Write-Progress -Activity 'Starting attnd.io' -Completed }
    foreach ($service in $Services) {
        if ($previous[$service.Name] -ne 'READY') {
            Write-AttndioServiceState $service 'FAILED'
            Show-AttndioLogs $service.Name $LogRoot
        }
    }
    return $false
}

function Show-AttndioDashboard {
    param([string]$LogRoot, [scriptblock]$Restart)
    $services = @(Get-AttndioServices)
    while ($true) {
        Write-Host "`n============================================================" -ForegroundColor Cyan
        Write-Host '  attnd.io | Development servers' -ForegroundColor Cyan
        Write-Host '============================================================' -ForegroundColor Cyan
        foreach ($service in $services) {
            Write-AttndioServiceState $service (Get-AttndioServiceState $service)
        }
        Write-Host "`n  R  Restart both     B  Restart backend    F  Restart frontend"
        Write-Host '  1  Backend logs     2  Frontend logs      S  Refresh status'
        Write-Host '  O  Open website    Q  Exit panel (servers keep running)'
        Write-Host "  Logs: $LogRoot"
        Write-Host "`nSelect a command and press Enter." -ForegroundColor Yellow
        $command = Read-Host 'attnd.io'
        if ($null -eq $command -or $command -eq 'q') { return }
        try {
            switch ($command.Trim().ToLowerInvariant()) {
                'r' { & $Restart 'both' }
                'b' { & $Restart 'backend' }
                'f' { & $Restart 'frontend' }
                '1' { Show-AttndioLogs 'backend' $LogRoot }
                '2' { Show-AttndioLogs 'frontend' $LogRoot }
                's' { }
                'o' { Start-Process 'http://localhost:8092/en' }
                'q' { return }
                default { Write-Host 'Choose R, B, F, 1, 2, S, O or Q.' -ForegroundColor Yellow }
            }
        } catch { Write-Host $_.Exception.Message -ForegroundColor Red }
    }
}
