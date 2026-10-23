# Start can return nonzero while an existing stack is still becoming ready.
# Only a successful probe permits the caller to stop/restart application servers.
function Wait-LocalSupabaseReady {
    param(
        [Parameter(Mandatory = $true)][scriptblock]$Start,
        [Parameter(Mandatory = $true)][scriptblock]$Probe,
        [Parameter(Mandatory = $true)][string]$LogPath,
        [ValidateRange(0, 600)][int]$TimeoutSeconds = 180,
        [ValidateRange(0, 10000)][int]$PollMilliseconds = 2000
    )
    $previousErrorAction = $ErrorActionPreference
    try {
        # PowerShell 5 treats native stderr status messages as error records.
        $ErrorActionPreference = 'Continue'
        & $Start | Out-Null
        $clock = [Diagnostics.Stopwatch]::StartNew()
        Write-Host 'Waiting for local Supabase (database and services)...'
        do {
            $isReady = $false
            try { $isReady = [bool](& $Probe) } catch { $isReady = $false }
            if ($isReady) { return }
            if ($clock.Elapsed.TotalSeconds -ge $TimeoutSeconds) { break }
            Start-Sleep -Milliseconds $PollMilliseconds
        } while ($true)
    } finally { $ErrorActionPreference = $previousErrorAction }
    throw "Local Supabase did not become ready within ${TimeoutSeconds}s; see $LogPath. No servers were stopped."
}
