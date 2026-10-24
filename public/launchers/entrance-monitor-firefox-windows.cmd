@echo off
setlocal
rem Attndio Entrance Monitor (Firefox). Opens the fullscreen entrance console.
rem Firefox is detected automatically. No administrator access is required.
set "ATTNDIO_LAUNCHER_FILE=%~f0"
powershell.exe -NoLogo -NoProfile -Command "$text=[IO.File]::ReadAllText($env:ATTNDIO_LAUNCHER_FILE); $body=[regex]::Split($text,'(?m)^# ATTNDIO_POWERSHELL\r?$')[1]; & ([scriptblock]::Create($body))"
set "ATTNDIO_EXIT=%ERRORLEVEL%"
if not "%ATTNDIO_EXIT%"=="0" pause
exit /b %ATTNDIO_EXIT%
# ATTNDIO_POWERSHELL
$ErrorActionPreference = 'Stop'
try {
  $monitorUrl = ''
  if (-not $monitorUrl) { $monitorUrl = Read-Host 'Paste the Attndio monitor URL (http or https)' }
  $uri = $null
  if (-not [Uri]::TryCreate($monitorUrl, [UriKind]::Absolute, [ref]$uri) -or
      $uri.Scheme -notin @('http','https') -or $uri.UserInfo -or $uri.Query -or $uri.Fragment -or
      $uri.AbsolutePath -notmatch '^/[a-zA-Z]{2,3}(-[a-zA-Z0-9]+)*/monitor/[a-zA-Z0-9-]+/?$') {
    throw 'Use the monitor page address, without passwords, query parameters or /printer.'
  }
  $candidates = @(
    $env:ATTNDIO_FIREFOX,
    "$env:ProgramFiles\Mozilla Firefox\firefox.exe",
    "${env:ProgramFiles(x86)}\Mozilla Firefox\firefox.exe",
    "$env:LOCALAPPDATA\Mozilla Firefox\firefox.exe"
  )
  $command = Get-Command firefox.exe -CommandType Application -ErrorAction SilentlyContinue
  if ($command) { $candidates += $command.Source }
  $firefox = $candidates | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
  if (-not $firefox) { throw 'Firefox was not found. Install Firefox, or set ATTNDIO_FIREFOX to firefox.exe.' }
  $profileDir = Join-Path $env:LOCALAPPDATA 'AttndioFirefox\profile'
  New-Item -ItemType Directory -Force -Path $profileDir | Out-Null
  $running = $null
  try { $running = Get-CimInstance Win32_Process -Filter "Name='firefox.exe'" -ErrorAction Stop | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($profileDir) } | Select-Object -First 1 } catch {}
  if ($running) { throw 'Close the Attndio Firefox window first, then run this launcher again.' }
  $silentValue = 'true'
  $userPrefs = @(
    ('user_pref("print.always_print_silent", ' + $silentValue + ');'),
    'user_pref("print.show_print_progress", false);',
    'user_pref("print.save_print_settings", true);',
    'user_pref("print.print_headerleft", "");',
    'user_pref("print.print_headercenter", "");',
    'user_pref("print.print_headerright", "");',
    'user_pref("print.print_footerleft", "");',
    'user_pref("print.print_footercenter", "");',
    'user_pref("print.print_footerright", "");',
    'user_pref("print.print_bgimages", true);',
    'user_pref("print.print_bgcolor", true);',
    'user_pref("print.print_shrink_to_fit", false);',
    'user_pref("print.print_margin_top", "0");',
    'user_pref("print.print_margin_bottom", "0");',
    'user_pref("print.print_margin_left", "0");',
    'user_pref("print.print_margin_right", "0");',
    'user_pref("browser.aboutwelcome.enabled", false);',
    'user_pref("browser.shell.checkDefaultBrowser", false);',
    'user_pref("browser.startup.homepage_override.mstone", "ignore");',
    'user_pref("browser.startup.page", 0);',
    'user_pref("browser.sessionstore.resume_from_crash", false);',
    'user_pref("browser.tabs.warnOnClose", false);',
    'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
    'user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);',
    'user_pref("app.update.enabled", false);',
    'user_pref("app.update.auto", false);'
  )
  [IO.File]::WriteAllText((Join-Path $profileDir 'user.js'), ($userPrefs -join [Environment]::NewLine), (New-Object System.Text.UTF8Encoding($false)))
  $target = $uri.AbsoluteUri.TrimEnd('/')
  $target += '/sign-in'
  $firefoxArgs = @('-no-remote','-profile', $profileDir)
  $firefoxArgs += '-kiosk'
  $firefoxArgs += $target
  $argLine = ($firefoxArgs | ForEach-Object { if ($_ -match '\s') { '"{0}"' -f $_ } else { $_ } }) -join ' '
  Start-Process -FilePath $firefox -ArgumentList $argLine
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
  exit 1
}
