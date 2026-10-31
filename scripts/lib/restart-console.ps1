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

function Get-AttndioLogFiles {
    param([ValidateSet('both', 'backend', 'frontend')][string]$Target = 'both', [string]$LogRoot)
    $roles = if ($Target -eq 'both') { @('backend', 'frontend') } else { @($Target) }
    foreach ($role in $roles) {
        [pscustomobject]@{ Role = $role; Stream = 'out'; Path = Join-Path $LogRoot "$role-restart.log" }
        [pscustomobject]@{ Role = $role; Stream = 'err'; Path = Join-Path $LogRoot "$role-restart.err.log" }
    }
}

function Get-AttndioLogLength {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) { return [long]0 }
    return [long](Get-Item -LiteralPath $Path).Length
}

function ConvertTo-AttndioVisibleLine {
    param([string]$Line)
    # Expo/Metro colorize output and redraw progress lines with \r; keep the last state only.
    $clean = [regex]::Replace($Line, "$([char]27)\[[0-9;?]*[ -/]*[@-~]", '')
    if ($clean.EndsWith("`r")) { $clean = $clean.Substring(0, $clean.Length - 1) }
    $lastReturn = $clean.LastIndexOf("`r")
    if ($lastReturn -ge 0) { $clean = $clean.Substring($lastReturn + 1) }
    return $clean.TrimEnd()
}

function Get-AttndioLogAppend {
    param([string]$Path, [long]$Offset, [string]$Carry = '')
    $result = [pscustomobject]@{ Lines = @(); Offset = [long]0; Carry = ''; Truncated = $false }
    $length = Get-AttndioLogLength $Path
    if ($length -lt $Offset) {
        # Start-Process recreates the redirected log on restart, so offsets expire at truncation.
        $Offset = [long]0
        $Carry = ''
        $result.Truncated = $true
    }
    if ($length -eq $Offset) {
        $result.Offset = $Offset
        $result.Carry = $Carry
        return $result
    }
    $stream = [IO.File]::Open($Path, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
    try {
        [void]$stream.Seek($Offset, [IO.SeekOrigin]::Begin)
        $buffer = New-Object byte[] ([int]($length - $Offset))
        $read = $stream.Read($buffer, 0, $buffer.Length)
    } finally { $stream.Dispose() }
    $parts = ($Carry + [Text.Encoding]::UTF8.GetString($buffer, 0, $read)) -split "`n"
    $carryOut = $parts[$parts.Count - 1]
    $lines = @()
    for ($index = 0; $index -lt $parts.Count - 1; $index++) {
        $line = ConvertTo-AttndioVisibleLine $parts[$index]
        if ($line) { $lines += $line }
    }
    # A progress line that never terminates must not grow without bound.
    if ($carryOut.Length -gt 8192) {
        $line = ConvertTo-AttndioVisibleLine $carryOut
        if ($line) { $lines += $line }
        $carryOut = ''
    }
    $result.Lines = $lines
    $result.Offset = $Offset + $read
    $result.Carry = $carryOut
    return $result
}

function Write-AttndioLogLine {
    param($File, [string]$Line)
    $tag = if ($File.Stream -eq 'err') { "[$($File.Role):err]" } else { "[$($File.Role)]" }
    $color = if ($File.Stream -eq 'err') { 'DarkYellow' } else { 'Gray' }
    Write-Host ('{0} {1}' -f $tag.PadRight(15), $Line) -ForegroundColor $color
}

function Write-AttndioLogSnapshot {
    param($File, [int]$Tail = 15)
    # An empty stderr file is the normal case and would only add noise.
    if ((Get-AttndioLogLength $File.Path) -eq 0) { return }
    Write-Host ('--- {0} (last {1} lines) ---' -f (Split-Path -Leaf $File.Path), $Tail) -ForegroundColor Cyan
    foreach ($line in @(Get-Content -LiteralPath $File.Path -Tail $Tail)) {
        $visible = ConvertTo-AttndioVisibleLine $line
        if ($visible) { Write-AttndioLogLine $File $visible }
    }
}

function Show-AttndioLogLive {
    param(
        # Follows the service logs live; the panel stays one key away.
        [ValidateSet('both', 'backend', 'frontend')][string]$Target = 'both',
        [string]$LogRoot,
        [scriptblock]$Restart,
        [ValidateRange(50, 5000)][int]$PollMilliseconds = 400,
        [scriptblock]$KeySource = {
            try { if ([Console]::KeyAvailable) { [Console]::ReadKey($true) } } catch { $null }
        }
    )
    $state = @{}
    $current = $Target
    $header = $true
    while ($true) {
        if ($header) {
            $scope = if ($current -eq 'both') { 'backend + frontend' } else { $current }
            Write-Host ''
            Write-Host "--- live logs: $scope ---" -ForegroundColor Cyan
            Write-Host '  1 backend   2 frontend   3 both   R restart all   B restart backend   F restart frontend' -ForegroundColor DarkGray
            Write-Host '  Q back to panel (servers keep running)' -ForegroundColor DarkGray
            $header = $false
        }
        foreach ($file in @(Get-AttndioLogFiles $current $LogRoot)) {
            if (-not $state.ContainsKey($file.Path)) {
                Write-AttndioLogSnapshot $file
                $state[$file.Path] = @{ Offset = (Get-AttndioLogLength $file.Path); Carry = '' }
                continue
            }
            $entry = $state[$file.Path]
            $update = Get-AttndioLogAppend -Path $file.Path -Offset $entry.Offset -Carry $entry.Carry
            $entry.Offset = $update.Offset
            $entry.Carry = $update.Carry
            if ($update.Truncated) {
                Write-Host ('--- {0} was recreated ---' -f (Split-Path -Leaf $file.Path)) -ForegroundColor DarkGray
            }
            foreach ($line in $update.Lines) { Write-AttndioLogLine $file $line }
        }
        Start-Sleep -Milliseconds $PollMilliseconds
        $key = & $KeySource
        if ($null -eq $key) { continue }
        if ($key.Key -eq 'Escape') { return 'panel' }
        switch ($([string]$key.KeyChar).ToLowerInvariant()) {
            '1' { $current = 'backend'; $header = $true }
            '2' { $current = 'frontend'; $header = $true }
            '3' { $current = 'both'; $header = $true }
            'q' { return 'panel' }
            { $_ -in 'r', 'b', 'f' } {
                $selection = switch ($_) { 'r' { 'both' } 'b' { 'backend' } 'f' { 'frontend' } }
                $state = @{}
                if ($Restart) { try { & $Restart $selection } catch { Write-Host $_.Exception.Message -ForegroundColor Red } }
                $current = $selection
                $header = $true
            }
        }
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
        Write-Host '  O  Open website    L  Live logs        Q  Exit panel (servers keep running)'
        Write-Host "  Logs: $LogRoot"
        Write-Host "`nSelect a command and press Enter." -ForegroundColor Yellow
        $command = Read-Host 'attnd.io'
        if ($null -eq $command) { return 'exit' }
        try {
            switch ($command.Trim().ToLowerInvariant()) {
                'r' { & $Restart 'both' }
                'b' { & $Restart 'backend' }
                'f' { & $Restart 'frontend' }
                '1' { Show-AttndioLogs 'backend' $LogRoot }
                '2' { Show-AttndioLogs 'frontend' $LogRoot }
                's' { }
                'o' { Start-Process 'http://localhost:8092/en' }
                'l' { return 'follow' }
                'q' { return 'exit' }
                default { Write-Host 'Choose R, B, F, 1, 2, S, O, L or Q.' -ForegroundColor Yellow }
            }
        } catch { Write-Host $_.Exception.Message -ForegroundColor Red }
    }
}
