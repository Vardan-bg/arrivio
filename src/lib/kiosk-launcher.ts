/**
 * Two self-contained launchers per platform and browser:
 * - setup: normal window -> monitor sign-in -> printer setup;
 * - monitor: fullscreen entrance console with silent printing.
 *
 * Chrome/Edge embed the paper policies and align the profile's last-used print
 * media; Firefox uses `print.always_print_silent` (no preview flash) and the
 * printer/paper chosen once in setup. No credentials are embedded.
 */
export type KioskPlatform = 'windows' | 'linux';
export type LauncherKind = 'monitor' | 'setup';
export type LauncherBrowser = 'chrome' | 'firefox';

export type LauncherPaper = { widthMm: number; heightMm: number };

/** Chrome's default-page-size policy takes micrometers; reject garbage input. */
function paperMicrometers(paper?: LauncherPaper): { width: number; height: number } | null {
  if (!paper) return null;
  const width = Math.round(Number(paper.widthMm) * 1000);
  const height = Math.round(Number(paper.heightMm) * 1000);
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  if (width < 30000 || width > 1000000 || height < 30000 || height > 1000000) return null;
  return { width, height };
}

/**
 * Firefox builds: a dedicated profile, silent printing and no preview flash.
 * Setup leaves silent mode off once so the printer/paper can be chosen; the
 * monitor launcher turns it on. Firefox applies per-printer paper settings that
 * the setup print stores in the same profile.
 */
function firefoxLauncher(
  platform: KioskPlatform,
  monitorUrl: string,
  kind: LauncherKind,
): { filename: string; content: string } {
  const silent = kind === 'setup' ? 'false' : 'true';
  if (platform === 'windows') {
    const content = `@echo off
setlocal
rem ${kind === 'setup' ? 'Attndio Entrance Monitor setup (Firefox). Opens the printer page in a normal window.' : 'Attndio Entrance Monitor (Firefox). Opens the fullscreen entrance console.'}
rem Firefox is detected automatically. No administrator access is required.
set "ATTNDIO_LAUNCHER_FILE=%~f0"
powershell.exe -NoLogo -NoProfile -Command "$text=[IO.File]::ReadAllText($env:ATTNDIO_LAUNCHER_FILE); $body=[regex]::Split($text,'(?m)^# ATTNDIO_POWERSHELL\\r?$')[1]; & ([scriptblock]::Create($body))"
set "ATTNDIO_EXIT=%ERRORLEVEL%"
if not "%ATTNDIO_EXIT%"=="0" pause
exit /b %ATTNDIO_EXIT%
# ATTNDIO_POWERSHELL
$ErrorActionPreference = 'Stop'
try {
  $monitorUrl = '${monitorUrl.replace(/'/g, "''")}'
  if (-not $monitorUrl) { $monitorUrl = Read-Host 'Paste the Attndio monitor URL (http or https)' }
  $uri = $null
  if (-not [Uri]::TryCreate($monitorUrl, [UriKind]::Absolute, [ref]$uri) -or
      $uri.Scheme -notin @('http','https') -or $uri.UserInfo -or $uri.Query -or $uri.Fragment -or
      $uri.AbsolutePath -notmatch '^/[a-zA-Z]{2,3}(-[a-zA-Z0-9]+)*/monitor/[a-zA-Z0-9-]+/?$') {
    throw 'Use the monitor page address, without passwords, query parameters or /printer.'
  }
  $candidates = @(
    $env:ATTNDIO_FIREFOX,
    "$env:ProgramFiles\\Mozilla Firefox\\firefox.exe",
    "\${env:ProgramFiles(x86)}\\Mozilla Firefox\\firefox.exe",
    "$env:LOCALAPPDATA\\Mozilla Firefox\\firefox.exe"
  )
  $command = Get-Command firefox.exe -CommandType Application -ErrorAction SilentlyContinue
  if ($command) { $candidates += $command.Source }
  $firefox = $candidates | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
  if (-not $firefox) { throw 'Firefox was not found. Install Firefox, or set ATTNDIO_FIREFOX to firefox.exe.' }
  $profileDir = Join-Path $env:LOCALAPPDATA 'AttndioFirefox\\profile'
  New-Item -ItemType Directory -Force -Path $profileDir | Out-Null
  $running = $null
  try { $running = Get-CimInstance Win32_Process -Filter "Name='firefox.exe'" -ErrorAction Stop | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($profileDir) } | Select-Object -First 1 } catch {}
  if ($running) { throw 'Close the Attndio Firefox window first, then run this launcher again.' }
  $silentValue = '${silent}'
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
  ${kind === 'setup' ? "$target += '/sign-in?printer=1'" : "$target += '/sign-in'"}
  $firefoxArgs = @('-no-remote','-profile', $profileDir)
  ${kind === 'monitor' ? "$firefoxArgs += '-kiosk'" : ''}
  $firefoxArgs += $target
  $argLine = ($firefoxArgs | ForEach-Object { if ($_ -match '\\s') { '"{0}"' -f $_ } else { $_ } }) -join ' '
  Start-Process -FilePath $firefox -ArgumentList $argLine
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
  exit 1
}
`;
    return {
      filename:
        kind === 'setup'
          ? 'Entrance Monitor Setup (Firefox).cmd'
          : 'Entrance Monitor (Firefox).cmd',
      content: content.replace(/\n/g, '\r\n'),
    };
  }
  const shellUrl = monitorUrl.replace(/'/g, `'"'"'`);
  return {
    filename:
      kind === 'setup' ? 'Entrance Monitor Setup (Firefox).sh' : 'Entrance Monitor (Firefox).sh',
    content: `#!/usr/bin/env bash
# ${kind === 'setup' ? 'Attndio Entrance Monitor setup (Firefox). Opens the printer page in a normal window.' : 'Attndio Entrance Monitor (Firefox). Opens the fullscreen entrance console.'}
# Firefox is detected automatically; no sudo is required.
set -euo pipefail
monitor_url='${shellUrl}'
if [[ -z "$monitor_url" ]]; then
  read -r -p 'Paste the Attndio monitor URL (http or https): ' monitor_url
fi
if [[ ! "$monitor_url" =~ ^https?://[^[:space:]/@?#]+/[a-zA-Z]{2,3}(-[a-zA-Z0-9]+)*/monitor/[a-zA-Z0-9-]+/?$ ]]; then
  printf '%s\\n' 'Use the monitor page address, without query parameters or /printer.' >&2
  exit 1
fi
firefox="\${ATTNDIO_FIREFOX:-}"
if [[ -z "$firefox" ]]; then
  for candidate in firefox firefox-esr; do
    if command -v "$candidate" >/dev/null 2>&1; then
      firefox="$(command -v "$candidate")"
      break
    fi
  done
fi
if [[ -z "$firefox" || ! -x "$firefox" ]]; then
  printf '%s\\n' 'Firefox was not found. Install it, or set ATTNDIO_FIREFOX to its executable.' >&2
  exit 1
fi
profile="\${XDG_CONFIG_HOME:-$HOME/.config}/attndio-firefox/profile"
mkdir -p "$profile"
silent_value='${silent}'
cat > "$profile/user.js" <<EOF
user_pref("print.always_print_silent", $silent_value);
user_pref("print.show_print_progress", false);
user_pref("print.save_print_settings", true);
user_pref("print.print_headerleft", "");
user_pref("print.print_headercenter", "");
user_pref("print.print_headerright", "");
user_pref("print.print_footerleft", "");
user_pref("print.print_footercenter", "");
user_pref("print.print_footerright", "");
user_pref("print.print_bgimages", true);
user_pref("print.print_bgcolor", true);
user_pref("print.print_shrink_to_fit", false);
user_pref("print.print_margin_top", "0");
user_pref("print.print_margin_bottom", "0");
user_pref("print.print_margin_left", "0");
user_pref("print.print_margin_right", "0");
user_pref("browser.aboutwelcome.enabled", false);
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("browser.startup.page", 0);
user_pref("browser.sessionstore.resume_from_crash", false);
user_pref("browser.tabs.warnOnClose", false);
user_pref("datareporting.policy.dataSubmissionEnabled", false);
user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);
user_pref("app.update.enabled", false);
user_pref("app.update.auto", false);
EOF
args=(-no-remote -profile "$profile")
${kind === 'monitor' ? 'args+=(-kiosk)' : ''}
target="\${monitor_url%/}"
${kind === 'setup' ? 'target+="/sign-in?printer=1"' : 'target+="/sign-in"'}
exec "$firefox" "\${args[@]}" "$target"
`,
  };
}

/** Launchers contain a public URL only; never embed monitor credentials. */
export function kioskLauncher(
  platform: KioskPlatform,
  monitorUrl = '',
  paper?: LauncherPaper,
  kind: LauncherKind = 'monitor',
  browser: LauncherBrowser = 'chrome',
): { filename: string; content: string } {
  if (monitorUrl) {
    const parsed = new URL(monitorUrl);
    if (
      !['http:', 'https:'].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash ||
      !/^\/[a-z]{2,3}(?:-[a-z0-9]+)*\/monitor\/[a-z0-9-]+\/?$/i.test(parsed.pathname)
    )
      throw new Error('A public attnd.io monitor URL is required');
    monitorUrl = parsed.href.replace(/\/$/, '');
  }
  if (browser === 'firefox') return firefoxLauncher(platform, monitorUrl, kind);
  const paperSize = paperMicrometers(paper);
  const windowsPaperPolicy = paperSize
    ? `  $paperPolicy = '{"name":"custom","custom_size":{"width":${paperSize.width},"height":${paperSize.height}}}'
  $chromePolicy = 'HKCU:\\Software\\Policies\\Google\\Chrome'
  New-Item -Path $chromePolicy -Force | Out-Null
  New-ItemProperty -Path $chromePolicy -Name 'PrintingPaperSizeDefault' -Value $paperPolicy -PropertyType String -Force | Out-Null
  New-ItemProperty -Path $chromePolicy -Name 'PrintHeaderFooter' -Value 0 -PropertyType DWord -Force | Out-Null
`
    : '';
  const windowsStickyPaper = paperSize
    ? `  $paperWidth = ${paperSize.width}
  $paperHeight = ${paperSize.height}
  $prefsPath = Join-Path $profile 'Default\\Preferences'
  $kioskRunning = $null
  try { $kioskRunning = Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" -ErrorAction Stop | Where-Object { $_.CommandLine -like '*AttndioKiosk*' } | Select-Object -First 1 } catch {}
  if ($kioskRunning) {
    Write-Host 'Close the Entrance Monitor Chrome window, then run the launcher again to apply the paper preference.'
  } elseif (Test-Path -LiteralPath $prefsPath) {
    try {
      $prefs = Get-Content -LiteralPath $prefsPath -Raw | ConvertFrom-Json
      $sticky = $prefs.printing.print_preview_sticky_settings
      if ($sticky -and $sticky.appState) {
        $state = $sticky.appState | ConvertFrom-Json
        $selected = $null
        foreach ($dest in @($state.recentDestinations)) {
          if ($dest.id -eq $state.selectedDestinationId) { $selected = $dest; break }
        }
        if (-not $selected -and $state.recentDestinations) { $selected = @($state.recentDestinations)[0] }
        $media = $null
        if ($selected -and $selected.capabilities.printer.media_size.option) {
          foreach ($option in @($selected.capabilities.printer.media_size.option)) {
            if ([int]$option.width_microns -eq $paperWidth -and [int]$option.height_microns -eq $paperHeight) { $media = $option; break }
          }
        }
        if ($media) {
          Copy-Item -LiteralPath $prefsPath -Destination ($prefsPath + '.attndio-backup') -Force
          $state | Add-Member -Force -NotePropertyName mediaSize -NotePropertyValue $media
          $sticky.appState = ($state | ConvertTo-Json -Depth 100 -Compress)
          [IO.File]::WriteAllText($prefsPath, ($prefs | ConvertTo-Json -Depth 100 -Compress), (New-Object Text.UTF8Encoding($false)))
        }
      }
    } catch {}
  }
`
    : '';
  const linuxPaperPolicy = paperSize
    ? `paper_policy='{"PrintHeaderFooter":false,"PrintingPaperSizeDefault":{"name":"custom","custom_size":{"width":${paperSize.width},"height":${paperSize.height}}}}'
paper_policy_applied=0
for dir in /etc/opt/chrome/policies/managed /etc/chromium/policies/managed /etc/chromium-browser/policies/managed; do
  if [ -d "$dir" ] && [ -w "$dir" ]; then
    printf '%s\\n' "$paper_policy" > "$dir/attndio-printing.json"
    paper_policy_applied=1
    break
  fi
done
if [ "$paper_policy_applied" -eq 0 ]; then
  printf 'Paper size ${paperSize.width / 1000} x ${paperSize.height / 1000} mm: set it as the printer default in CUPS if the print dialog does not preselect it.\\n'
fi
`
    : '';
  if (platform === 'windows') {
    const content = `@echo off
setlocal
rem ${kind === 'setup' ? 'attnd.io Entrance Monitor setup. Opens the printer page in a normal window.' : 'attnd.io Entrance Monitor. Opens the fullscreen entrance console.'}
rem Chrome is detected automatically. No administrator access is required.
set "ATTNDIO_LAUNCHER_FILE=%~f0"
powershell.exe -NoLogo -NoProfile -Command "$text=[IO.File]::ReadAllText($env:ATTNDIO_LAUNCHER_FILE); $body=[regex]::Split($text,'(?m)^# ATTNDIO_POWERSHELL\\r?$')[1]; & ([scriptblock]::Create($body))"
set "ATTNDIO_EXIT=%ERRORLEVEL%"
if not "%ATTNDIO_EXIT%"=="0" pause
exit /b %ATTNDIO_EXIT%
# ATTNDIO_POWERSHELL
$ErrorActionPreference = 'Stop'
try {
  $monitorUrl = '${monitorUrl.replace(/'/g, "''")}'
  if (-not $monitorUrl) { $monitorUrl = Read-Host 'Paste the attnd.io monitor URL (http or https)' }
  $uri = $null
  if (-not [Uri]::TryCreate($monitorUrl, [UriKind]::Absolute, [ref]$uri) -or
      $uri.Scheme -notin @('http','https') -or $uri.UserInfo -or $uri.Query -or $uri.Fragment -or
      $uri.AbsolutePath -notmatch '^/[a-zA-Z]{2,3}(-[a-zA-Z0-9]+)*/monitor/[a-zA-Z0-9-]+/?$') {
    throw 'Use the monitor page address, without passwords, query parameters or /printer.'
  }
  $candidates = @(
    $env:ATTNDIO_CHROME,
    "$env:ProgramFiles\\Google\\Chrome\\Application\\chrome.exe",
    "\${env:ProgramFiles(x86)}\\Google\\Chrome\\Application\\chrome.exe",
    "$env:LOCALAPPDATA\\Google\\Chrome\\Application\\chrome.exe"
  )
  foreach ($key in @('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe',
    'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe',
    'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe')) {
    $entry = Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue
    if ($entry) { $candidates += $entry.'(default)' }
  }
  $command = Get-Command chrome.exe -CommandType Application -ErrorAction SilentlyContinue
  if ($command) { $candidates += $command.Source }
  $chrome = $candidates | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
  if (-not $chrome) { throw 'Google Chrome was not found. Install Chrome, or set ATTNDIO_CHROME to chrome.exe.' }
  $profile = Join-Path $env:LOCALAPPDATA 'AttndioKiosk\\Chrome'
${windowsPaperPolicy}${windowsStickyPaper}  $arguments = @('--no-first-run','--no-default-browser-check', ('--user-data-dir="{0}"' -f $profile))
  $target = $uri.AbsoluteUri.TrimEnd('/')
  ${kind === 'setup' ? "$target += '/sign-in?printer=1'" : "$target += '/sign-in'; $arguments += @('--kiosk','--kiosk-printing')"}
  $arguments += ('"{0}"' -f $target)
  # Visible browser window is intentional: ${kind === 'setup' ? 'this is the printer setup window.' : 'this is the entrance kiosk.'}
  Start-Process -FilePath $chrome -ArgumentList $arguments -WindowStyle Normal
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
  exit 1
}
`;
    return {
      filename: kind === 'setup' ? 'Entrance Monitor Setup.cmd' : 'Entrance Monitor.cmd',
      content: content.replace(/\n/g, '\r\n'),
    };
  }
  const shellUrl = monitorUrl.replace(/'/g, `'"'"'`);
  return {
    filename: kind === 'setup' ? 'Entrance Monitor Setup.sh' : 'Entrance Monitor.sh',
    content: `#!/usr/bin/env bash
# ${kind === 'setup' ? 'attnd.io Entrance Monitor setup. Opens the printer page in a normal window.' : 'attnd.io Entrance Monitor. Opens the fullscreen entrance console.'}
# Chrome/Chromium is detected automatically; no sudo is required.
set -euo pipefail
monitor_url='${shellUrl}'
if [[ -z "$monitor_url" ]]; then
  read -r -p 'Paste the attnd.io monitor URL (http or https): ' monitor_url
fi
if [[ ! "$monitor_url" =~ ^https?://[^[:space:]/@?#]+/[a-zA-Z]{2,3}(-[a-zA-Z0-9]+)*/monitor/[a-zA-Z0-9-]+/?$ ]]; then
  printf '%s\\n' 'Use the monitor page address, without query parameters or /printer.' >&2
  exit 1
fi
chrome="\${ATTNDIO_CHROME:-}"
if [[ -z "$chrome" ]]; then
  for candidate in google-chrome google-chrome-stable chromium chromium-browser; do
    if command -v "$candidate" >/dev/null 2>&1; then
      chrome="$(command -v "$candidate")"
      break
    fi
  done
fi
if [[ -z "$chrome" || ! -x "$chrome" ]]; then
  printf '%s\\n' 'Chrome/Chromium was not found. Install it, or set ATTNDIO_CHROME to its executable.' >&2
  exit 1
fi
profile="\${XDG_CONFIG_HOME:-$HOME/.config}/attndio-kiosk/chrome"
if [[ "$chrome" == /snap/bin/* ]]; then
  profile="$HOME/snap/chromium/common/attndio-kiosk"
fi
${linuxPaperPolicy}args=(--no-first-run --no-default-browser-check "--user-data-dir=$profile")
monitor_url="\${monitor_url%/}"
${kind === 'setup' ? 'monitor_url+="/sign-in?printer=1"' : 'monitor_url+="/sign-in"; args+=(--kiosk --kiosk-printing)'}
exec "$chrome" "\${args[@]}" "$monitor_url"
`,
  };
}

/** Scoped devices use the same printer/fullscreen browser profiles as the original monitor.
 * The generated script embeds only a public connection URL, never a device credential.
 */
export function pairedKioskLauncher(
  platform: KioskPlatform,
  monitorUrl: string,
  scope: 'terminal' | 'display',
  paper?: LauncherPaper,
  kind: LauncherKind = 'monitor',
  browser: LauncherBrowser = 'firefox',
) {
  const base = new URL(monitorUrl);
  const match = base.pathname.match(
    /^\/([a-zA-Z]{2,3}(?:-[a-zA-Z0-9]+)*)\/monitor\/([a-zA-Z0-9-]+)\/?$/,
  );
  if (
    !match ||
    !['http:', 'https:'].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    !['terminal', 'display'].includes(scope)
  )
    throw new Error('Invalid device connection URL');
  const target = `${base.origin}/${match[1]}/device?scope=${scope}&queue=${match[2]}&persistent=1${kind === 'setup' ? '&printer=1' : ''}`;
  const file = kioskLauncher(platform, monitorUrl, paper, kind, browser);
  // Keep the launcher's strict validation of the supplied base address. Substitute
  // only the final browser destination after validation, with a shell-safe literal.
  const psTarget = target.replace(/'/g, "''");
  const shTarget = target.replace(/'/g, `'"'"'`);
  let content = file.content
    .replace("$target = $uri.AbsoluteUri.TrimEnd('/')", `$target = '${psTarget}'`)
    .replace(/\$target \+= '\/sign-in(?:\?printer=1)?'/g, '')
    .replace('target="${monitor_url%/}"', `target='${shTarget}'`)
    .replace(/target\+="\/sign-in(?:\?printer=1)?"/g, '')
    .replace('monitor_url="${monitor_url%/}"', `monitor_url='${shTarget}'`)
    .replace(/monitor_url\+="\/sign-in(?:\?printer=1)?"/g, '');
  // Empty setup statements are harmless; fullscreen flags remain on run launchers.
  content = content.replace(/^; /gm, '').replace(/^  ; /gm, '  ');
  return {
    filename: file.filename.replace(
      'Entrance Monitor',
      scope === 'terminal' ? 'Entrance Terminal' : 'Call Display',
    ),
    content,
  };
}
