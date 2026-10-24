@echo off
setlocal
rem attnd.io Entrance Monitor. Opens the fullscreen entrance console.
rem Chrome is detected automatically. No administrator access is required.
set "ATTNDIO_LAUNCHER_FILE=%~f0"
powershell.exe -NoLogo -NoProfile -Command "$text=[IO.File]::ReadAllText($env:ATTNDIO_LAUNCHER_FILE); $body=[regex]::Split($text,'(?m)^# ATTNDIO_POWERSHELL\r?$')[1]; & ([scriptblock]::Create($body))"
set "ATTNDIO_EXIT=%ERRORLEVEL%"
if not "%ATTNDIO_EXIT%"=="0" pause
exit /b %ATTNDIO_EXIT%
# ATTNDIO_POWERSHELL
$ErrorActionPreference = 'Stop'
try {
  $monitorUrl = ''
  if (-not $monitorUrl) { $monitorUrl = Read-Host 'Paste the attnd.io monitor URL (http or https)' }
  $uri = $null
  if (-not [Uri]::TryCreate($monitorUrl, [UriKind]::Absolute, [ref]$uri) -or
      $uri.Scheme -notin @('http','https') -or $uri.UserInfo -or $uri.Query -or $uri.Fragment -or
      $uri.AbsolutePath -notmatch '^/[a-zA-Z]{2,3}(-[a-zA-Z0-9]+)*/monitor/[a-zA-Z0-9-]+/?$') {
    throw 'Use the monitor page address, without passwords, query parameters or /printer.'
  }
  $candidates = @(
    $env:ATTNDIO_CHROME,
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
  )
  foreach ($key in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe',
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe')) {
    $entry = Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue
    if ($entry) { $candidates += $entry.'(default)' }
  }
  $command = Get-Command chrome.exe -CommandType Application -ErrorAction SilentlyContinue
  if ($command) { $candidates += $command.Source }
  $chrome = $candidates | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
  if (-not $chrome) { throw 'Google Chrome was not found. Install Chrome, or set ATTNDIO_CHROME to chrome.exe.' }
  $profile = Join-Path $env:LOCALAPPDATA 'AttndioKiosk\Chrome'
  $arguments = @('--no-first-run','--no-default-browser-check', ('--user-data-dir="{0}"' -f $profile))
  $target = $uri.AbsoluteUri.TrimEnd('/')
  $target += '/sign-in'; $arguments += @('--kiosk','--kiosk-printing')
  $arguments += ('"{0}"' -f $target)
  # Visible browser window is intentional: this is the entrance kiosk.
  Start-Process -FilePath $chrome -ArgumentList $arguments -WindowStyle Normal
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
  exit 1
}
