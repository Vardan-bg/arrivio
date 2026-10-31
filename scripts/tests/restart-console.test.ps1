$ErrorActionPreference = 'Stop'
$scriptsRoot = Split-Path -Parent $PSScriptRoot
. (Join-Path $scriptsRoot 'lib/restart-console.ps1')

function Assert($Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}

$services = @(Get-AttndioServices)
Assert ($services.Count -eq 2) 'Default selection must include both services.'
Assert (@(Get-AttndioServices 'backend')[0].Port -eq 3000) 'Wrong backend selection.'
Assert (@(Get-AttndioServices 'frontend')[0].Port -eq 8092) 'Wrong frontend selection.'

& {
    function Invoke-WebRequest { return @{ StatusCode = 200 } }
    Assert ((Get-AttndioServiceState $services[0]) -eq 'READY') 'Did not accept HTTP 200.'
    Assert ((Get-AttndioServiceState $services[0] @{ HasExited = $true }) -eq 'FAILED') 'Ignored an exited worker.'
    function Invoke-WebRequest { param($Uri)
        Assert ($Uri -eq 'http://127.0.0.1:8092/status') 'Frontend readiness must not render an app page.'
        return @{ StatusCode = 200; Content = 'packager-status:running' }
    }
    Assert ((Get-AttndioServiceState $services[1]) -eq 'READY') 'Did not recognize Metro readiness.'
    function Invoke-WebRequest { return @{ StatusCode = 200; Content = [Text.Encoding]::UTF8.GetBytes('packager-status:running') } }
    Assert ((Get-AttndioServiceState $services[1]) -eq 'READY') 'Did not decode a Metro response without Content-Type.'
    function Invoke-WebRequest { return @{ StatusCode = 200; Content = '<html>Some other server</html>' } }
    Assert ((Get-AttndioServiceState $services[1]) -eq 'DOWN') 'Accepted an unrelated HTTP server as Metro.'
    function Invoke-WebRequest { throw 'Not listening yet' }
    Assert ((Get-AttndioServiceState $services[0]) -eq 'DOWN') 'Ignored an unavailable service.'
}

& {
    $script:probes = @{ backend = 0; frontend = 0 }
    function Get-AttndioServiceState($Service, $Process) {
        $script:probes[$Service.Name]++
        if ($Service.Name -eq 'frontend' -and $script:probes.frontend -lt 2) { return 'DOWN' }
        return 'READY'
    }
    $ready = Wait-AttndioServices $services @{} '.' -PollMilliseconds 0 -TimeoutSeconds 10
    Assert $ready 'Did not wait for both services.'
    Assert ($script:probes.backend -eq 2) 'Readiness must recheck an already-ready service.'
}

& {
    $script:logged = @()
    function Get-AttndioServiceState($Service, $Process) {
        if ($Service.Name -eq 'backend') { return 'READY' }
        return 'FAILED'
    }
    function Show-AttndioLogs($Role, $LogRoot) { $script:logged += $Role }
    Assert (-not (Wait-AttndioServices $services @{} '.' -TimeoutSeconds 10)) 'Accepted a failed worker.'
    Assert (($script:logged -join ',') -eq 'frontend') 'Failure must show only the failed service logs.'
    function Get-AttndioServiceState { return 'DOWN' }
    $script:logged = @()
    Assert (-not (Wait-AttndioServices $services @{} '.' -TimeoutSeconds 0)) 'Accepted a startup timeout.'
    Assert ($script:logged.Count -eq 2) 'Timeout must show diagnostic logs.'
}

# Launch a harmless real worker: stdin must be EOF even with an interactive parent.
$testRoot = Join-Path (Split-Path -Parent $scriptsRoot) ('.tmp/restart-tests-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testRoot -Force | Out-Null
try {
    $workerPath = Join-Path $testRoot 'worker with spaces.ps1'
    Set-Content -LiteralPath $workerPath -Value @'
param([string]$Mode)
$inputText = [Console]::In.ReadToEnd()
[Console]::Out.WriteLine("worker=$Mode stdin=$($inputText.Length)")
[Console]::Error.WriteLine('stderr captured')
'@
    $worker = Start-AttndioService -Role 'frontend' -ShellPath (Get-Process -Id $PID).Path `
        -ScriptPath $workerPath -ProjectRoot $testRoot -LogRoot $testRoot
    Assert ($worker.WaitForExit(10000)) 'Worker blocked waiting for console input.'
    $worker.WaitForExit() # Flush redirected output callbacks.
    Assert ((Get-Content (Join-Path $testRoot 'frontend-restart.log') -Raw) -match 'worker=frontend stdin=0') 'stdin was not isolated or stdout was lost.'
    Assert ((Get-Content (Join-Path $testRoot 'frontend-restart.err.log') -Raw) -match 'stderr captured') 'stderr was lost.'
} finally {
    if ($worker -and -not $worker.HasExited) { $worker.Kill(); $worker.WaitForExit() }
    # Verify the resolved target before removing the unique test directory.
    $scratchRoot = [IO.Path]::GetFullPath((Join-Path (Split-Path -Parent $scriptsRoot) '.tmp'))
    $resolvedTestRoot = [IO.Path]::GetFullPath($testRoot)
    Assert ($resolvedTestRoot.StartsWith($scratchRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) 'Test cleanup escaped .tmp.'
    Remove-Item -LiteralPath $testRoot -Recurse -Force
}

# Load only the restart function; never run the real app or stop actual processes.
$parseErrors = $null
$ast = [Management.Automation.Language.Parser]::ParseFile((Join-Path $scriptsRoot 'restart-attndio.ps1'), [ref]$null, [ref]$parseErrors)
Assert ($parseErrors.Count -eq 0) 'Launcher has syntax errors.'
$definition = $ast.Find({ param($item) $item -is [Management.Automation.Language.FunctionDefinitionAst] -and $item.Name -eq 'Restart-AttndioServers' }, $false)
Invoke-Expression $definition.Extent.Text
& {
    $projectRoot = 'C:\attndio-test'
    $logRoot = '.'
    $script:envExit = 0
    $script:occupied = $false
    function node { $global:LASTEXITCODE = $script:envExit }
    function Test-Path { return $false }
    function Get-CimInstance {
        @(
            [pscustomobject]@{ ProcessId = 10; ParentProcessId = 1; Name = 'node.exe'; CommandLine = 'C:\attndio-test\backend\node_modules\tsx watch src/server.ts' }
            [pscustomobject]@{ ProcessId = 20; ParentProcessId = 1; Name = 'node.exe'; CommandLine = 'C:\attndio-test\node_modules\expo start --dev-client' }
            [pscustomobject]@{ ProcessId = 30; ParentProcessId = 1; Name = 'node.exe'; CommandLine = 'unrelated server' }
        )
    }
    function Get-NetTCPConnection { param($State, $LocalPort)
        if ($script:occupied) { return [pscustomobject]@{ LocalPort = $LocalPort; OwningProcess = 30 } }
    }
    function Stop-Process { param($Id, [switch]$Force) $script:stopped += $Id }
    function Start-Sleep { }
    function Get-Process { return @{ Path = 'powershell.exe' } }
    function Start-AttndioService { param($Role) $script:started += $Role; return @{ HasExited = $false } }
    function Wait-AttndioServices { return $true }
    foreach ($selection in @('backend', 'frontend', 'both')) {
        $script:stopped = @(); $script:started = @()
        Restart-AttndioServers $selection | Out-Null
        $expectedIds = switch ($selection) { 'backend' { '10' }; 'frontend' { '20' }; 'both' { '10,20' } }
        Assert ((($script:stopped | Sort-Object) -join ',') -eq $expectedIds) "Wrong processes stopped for $selection."
        Assert (($script:started -join ',') -eq ((Get-AttndioServices $selection).Name -join ',')) "Wrong services started for $selection."
    }
    $script:envExit = 1; $script:stopped = @(); $script:started = @()
    $failed = $false
    try { Restart-AttndioServers 'both' | Out-Null } catch { $failed = $true }
    Assert ($failed -and $script:stopped.Count -eq 0 -and $script:started.Count -eq 0) 'Failed preflight interrupted servers.'
    $script:envExit = 0; $script:occupied = $true
    $failed = $false
    try { Restart-AttndioServers 'frontend' | Out-Null } catch { $failed = $true }
    Assert ($failed -and $script:started.Count -eq 0) 'Started a duplicate on an occupied port.'
}

& {
    $script:commands = [Collections.Generic.Queue[string]]::new()
    @('b', 'f', 'r', '1', '2', 's', 'q') | ForEach-Object { $script:commands.Enqueue($_) }
    $script:restarts = @(); $script:logs = @()
    function Read-Host { return $script:commands.Dequeue() }
    function Get-AttndioServiceState { return 'READY' }
    function Show-AttndioLogs($Role, $LogRoot) { $script:logs += $Role }
    $action = Show-AttndioDashboard -LogRoot '.' -Restart { param($selection) $script:restarts += $selection }
    Assert (($script:restarts -join ',') -eq 'backend,frontend,both') 'Menu restart commands are incorrect.'
    Assert (($script:logs -join ',') -eq 'backend,frontend') 'Menu log commands are incorrect.'
    Assert ($script:commands.Count -eq 0) 'Menu did not exit with Q.'
    Assert ($action -eq 'exit') 'Q must close the panel.'
}

& {
    $script:commands = [Collections.Generic.Queue[string]]::new()
    @('l') | ForEach-Object { $script:commands.Enqueue($_) }
    function Read-Host { return $script:commands.Dequeue() }
    function Get-AttndioServiceState { return 'READY' }
    $action = Show-AttndioDashboard -LogRoot '.' -Restart { param($selection) }
    Assert ($action -eq 'follow') 'L must return to the live log view.'
}

# Live follower: ANSI/progress cleanup, incremental offsets, truncation, selectable scope.
& {
    $logRoot = Join-Path (Split-Path -Parent $scriptsRoot) ('.tmp/restart-log-tests-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $logRoot -Force | Out-Null
    try {
        Assert ((Get-AttndioLogFiles 'both' $logRoot).Count -eq 4) 'Both must follow stdout and stderr per service.'
        Assert (@(Get-AttndioLogFiles 'backend' $logRoot | Where-Object Path -match 'frontend').Count -eq 0) 'Scope filter leaked the other service.'
        Assert ((ConvertTo-AttndioVisibleLine "$([char]27)[32mBundling$([char]27)[0m 10%") -eq 'Bundling 10%') 'ANSI codes were kept.'
        Assert ((ConvertTo-AttndioVisibleLine "progress 10%`rprogress 99%") -eq 'progress 99%') 'Progress redraws were not collapsed.'
        Assert ((ConvertTo-AttndioVisibleLine "plain`r") -eq 'plain') 'CRLF ending was not removed.'

        $log = Join-Path $logRoot 'frontend-restart.log'
        [IO.File]::WriteAllText($log, "one`ntwo`npar")
        $first = Get-AttndioLogAppend -Path $log -Offset 0 -Carry ''
        Assert (($first.Lines -join ',') -eq 'one,two') 'First read must emit complete lines only.'
        Assert ($first.Carry -eq 'par') 'A partial line must be carried.'

        [IO.File]::AppendAllText($log, "tial`nthird`n")
        $second = Get-AttndioLogAppend -Path $log -Offset $first.Offset -Carry $first.Carry
        Assert (($second.Lines -join ',') -eq 'partial,third') 'The carried fragment was not completed.'
        Assert (-not $second.Truncated) 'A growing log must not report truncation.'

        [IO.File]::WriteAllText($log, "reset`n")
        $third = Get-AttndioLogAppend -Path $log -Offset $second.Offset -Carry $second.Carry
        Assert ($third.Truncated -and ($third.Lines -join ',') -eq 'reset') 'A truncated log must restart at offset 0.'

        $missing = Get-AttndioLogAppend -Path (Join-Path $logRoot 'absent.log') -Offset 0 -Carry ''
        Assert ($missing.Lines.Count -eq 0 -and $missing.Offset -eq 0 -and -not $missing.Truncated) 'A missing log must not throw.'

        $keys = [Collections.Generic.Queue[string]]::new()
        @('2', 'r', '3', 'q') | ForEach-Object { $keys.Enqueue($_) }
        $script:restarted = @()
        $action = Show-AttndioLogLive -Target 'backend' -LogRoot $logRoot -PollMilliseconds 50 `
            -Restart { param($selection) $script:restarted += $selection } `
            -KeySource { if ($keys.Count -eq 0) { return $null }; [pscustomobject]@{ Key = 'None'; KeyChar = [char]$keys.Dequeue()[0] } }
        Assert ($action -eq 'panel') 'Q must return from live logs to the panel.'
        Assert (($script:restarted -join ',') -eq 'both') 'R must restart both services from the live view.'
    } finally {
        $scratchRoot = [IO.Path]::GetFullPath((Join-Path (Split-Path -Parent $scriptsRoot) '.tmp'))
        $resolvedLogRoot = [IO.Path]::GetFullPath($logRoot)
        Assert ($resolvedLogRoot.StartsWith($scratchRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) 'Test cleanup escaped .tmp.'
        Remove-Item -LiteralPath $logRoot -Recurse -Force
    }
}
Write-Host 'PASS: service selection, readiness, failures, stdin isolation, selective restart, preflight, menu and live logs.' -ForegroundColor Green
