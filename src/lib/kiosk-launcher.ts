/**
 * Two self-contained launchers per platform:
 * - setup: normal window -> monitor sign-in -> printer setup;
 * - monitor: fullscreen entrance console with kiosk printing.
 *
 * When a saved paper is embedded, both write Chrome's per-user page-size and
 * header/footer policies. While Chrome is closed they also align the kiosk
 * profile's last-used print media, because `--kiosk-printing` reuses that
 * state instead of the page's CSS size. No credentials are embedded.
 */
export type KioskPlatform = 'windows' | 'linux';
export type LauncherKind = 'monitor' | 'setup';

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

/** Launchers contain a public URL only; never embed monitor credentials. */
export function kioskLauncher(
  platform: KioskPlatform,
  monitorUrl = '',
  paper?: LauncherPaper,
  kind: LauncherKind = 'monitor',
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
      throw new Error('A public Arrivio monitor URL is required');
    monitorUrl = parsed.href.replace(/\/$/, '');
  }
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
  try { $kioskRunning = Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" -ErrorAction Stop | Where-Object { $_.CommandLine -like '*ArrivioKiosk*' } | Select-Object -First 1 } catch {}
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
          Copy-Item -LiteralPath $prefsPath -Destination ($prefsPath + '.arrivio-backup') -Force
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
    printf '%s\\n' "$paper_policy" > "$dir/arrivio-printing.json"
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
rem ${kind === 'setup' ? 'Arrivio Entrance Monitor setup. Opens the printer page in a normal window.' : 'Arrivio Entrance Monitor. Opens the fullscreen entrance console.'}
rem Chrome is detected automatically. No administrator access is required.
set "ARRIVIO_LAUNCHER_FILE=%~f0"
powershell.exe -NoLogo -NoProfile -Command "$text=[IO.File]::ReadAllText($env:ARRIVIO_LAUNCHER_FILE); $body=[regex]::Split($text,'(?m)^# ARRIVIO_POWERSHELL\\r?$')[1]; & ([scriptblock]::Create($body))"
set "ARRIVIO_EXIT=%ERRORLEVEL%"
if not "%ARRIVIO_EXIT%"=="0" pause
exit /b %ARRIVIO_EXIT%
# ARRIVIO_POWERSHELL
$ErrorActionPreference = 'Stop'
try {
  $monitorUrl = '${monitorUrl.replace(/'/g, "''")}'
  if (-not $monitorUrl) { $monitorUrl = Read-Host 'Paste the Arrivio monitor URL (http or https)' }
  $uri = $null
  if (-not [Uri]::TryCreate($monitorUrl, [UriKind]::Absolute, [ref]$uri) -or
      $uri.Scheme -notin @('http','https') -or $uri.UserInfo -or $uri.Query -or $uri.Fragment -or
      $uri.AbsolutePath -notmatch '^/[a-zA-Z]{2,3}(-[a-zA-Z0-9]+)*/monitor/[a-zA-Z0-9-]+/?$') {
    throw 'Use the monitor page address, without passwords, query parameters or /printer.'
  }
  $candidates = @(
    $env:ARRIVIO_CHROME,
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
  if (-not $chrome) { throw 'Google Chrome was not found. Install Chrome, or set ARRIVIO_CHROME to chrome.exe.' }
  $profile = Join-Path $env:LOCALAPPDATA 'ArrivioKiosk\\Chrome'
${windowsPaperPolicy}${windowsStickyPaper}  $arguments = @('--no-first-run','--no-default-browser-check', ('--user-data-dir="{0}"' -f $profile))
  $target = $uri.AbsoluteUri.TrimEnd('/')
  ${kind === 'setup' ? "$target += '/sign-in?printer=1'" : "$arguments += @('--kiosk','--kiosk-printing')"}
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
# ${kind === 'setup' ? 'Arrivio Entrance Monitor setup. Opens the printer page in a normal window.' : 'Arrivio Entrance Monitor. Opens the fullscreen entrance console.'}
# Chrome/Chromium is detected automatically; no sudo is required.
set -euo pipefail
monitor_url='${shellUrl}'
if [[ -z "$monitor_url" ]]; then
  read -r -p 'Paste the Arrivio monitor URL (http or https): ' monitor_url
fi
if [[ ! "$monitor_url" =~ ^https?://[^[:space:]/@?#]+/[a-zA-Z]{2,3}(-[a-zA-Z0-9]+)*/monitor/[a-zA-Z0-9-]+/?$ ]]; then
  printf '%s\\n' 'Use the monitor page address, without query parameters or /printer.' >&2
  exit 1
fi
chrome="\${ARRIVIO_CHROME:-}"
if [[ -z "$chrome" ]]; then
  for candidate in google-chrome google-chrome-stable chromium chromium-browser; do
    if command -v "$candidate" >/dev/null 2>&1; then
      chrome="$(command -v "$candidate")"
      break
    fi
  done
fi
if [[ -z "$chrome" || ! -x "$chrome" ]]; then
  printf '%s\\n' 'Chrome/Chromium was not found. Install it, or set ARRIVIO_CHROME to its executable.' >&2
  exit 1
fi
profile="\${XDG_CONFIG_HOME:-$HOME/.config}/arrivio-kiosk/chrome"
if [[ "$chrome" == /snap/bin/* ]]; then
  profile="$HOME/snap/chromium/common/arrivio-kiosk"
fi
${linuxPaperPolicy}args=(--no-first-run --no-default-browser-check "--user-data-dir=$profile")
monitor_url="\${monitor_url%/}"
${kind === 'setup' ? 'monitor_url+="/sign-in?printer=1"' : 'args+=(--kiosk --kiosk-printing)'}
exec "$chrome" "\${args[@]}" "$monitor_url"
`,
  };
}
