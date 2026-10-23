$ErrorActionPreference = 'Stop'
. (Join-Path (Split-Path -Parent $PSScriptRoot) 'lib/local-supabase.ps1')

# An already-starting stack may return exit 1, then pass the readiness probes.
$script:probes = 0
Wait-LocalSupabaseReady -Start { $global:LASTEXITCODE = 1 } -Probe {
    $script:probes++
    return ($script:probes -ge 3)
} -LogPath 'test.log' -PollMilliseconds 0 -TimeoutSeconds 10
if ($script:probes -ne 3) { throw 'Did not wait for the starting stack.' }

# A successful start command is insufficient when the database never gets ready.
$failed = $false
try {
    Wait-LocalSupabaseReady -Start { $global:LASTEXITCODE = 0 } -Probe { $false } -LogPath 'test.log' -TimeoutSeconds 0
} catch {
    $failed = $_.Exception.Message -match 'No servers were stopped'
}
if (-not $failed) { throw 'Accepted a non-ready stack.' }
if ($ErrorActionPreference -ne 'Stop') { throw 'Leaked error preference.' }

# A transient Docker/CLI error during a probe must also be retried.
$script:probes = 0
Wait-LocalSupabaseReady -Start {} -Probe {
    $script:probes++
    if ($script:probes -eq 1) { throw 'Starting' }
    return $true
} -LogPath 'test.log' -PollMilliseconds 0 -TimeoutSeconds 10
if ($script:probes -ne 2) { throw 'Did not retry a transient probe failure.' }

$failed = $false
try {
    Wait-LocalSupabaseReady -Start { throw 'Cannot launch CLI' } -Probe { throw 'Must not probe' } -LogPath 'test.log'
} catch { $failed = $_.Exception.Message -eq 'Cannot launch CLI' }
if (-not $failed -or $ErrorActionPreference -ne 'Stop') { throw 'Did not restore preference after a launch error.' }
Write-Host 'PASS: starting stack, unavailable stack, transient probe and preference restoration.'
