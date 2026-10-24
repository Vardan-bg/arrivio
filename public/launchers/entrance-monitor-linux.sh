#!/usr/bin/env bash
# attnd.io Entrance Monitor. Opens the fullscreen entrance console.
# Chrome/Chromium is detected automatically; no sudo is required.
set -euo pipefail
monitor_url=''
if [[ -z "$monitor_url" ]]; then
  read -r -p 'Paste the attnd.io monitor URL (http or https): ' monitor_url
fi
if [[ ! "$monitor_url" =~ ^https?://[^[:space:]/@?#]+/[a-zA-Z]{2,3}(-[a-zA-Z0-9]+)*/monitor/[a-zA-Z0-9-]+/?$ ]]; then
  printf '%s\n' 'Use the monitor page address, without query parameters or /printer.' >&2
  exit 1
fi
chrome="${ATTNDIO_CHROME:-}"
if [[ -z "$chrome" ]]; then
  for candidate in google-chrome google-chrome-stable chromium chromium-browser; do
    if command -v "$candidate" >/dev/null 2>&1; then
      chrome="$(command -v "$candidate")"
      break
    fi
  done
fi
if [[ -z "$chrome" || ! -x "$chrome" ]]; then
  printf '%s\n' 'Chrome/Chromium was not found. Install it, or set ATTNDIO_CHROME to its executable.' >&2
  exit 1
fi
profile="${XDG_CONFIG_HOME:-$HOME/.config}/attndio-kiosk/chrome"
if [[ "$chrome" == /snap/bin/* ]]; then
  profile="$HOME/snap/chromium/common/attndio-kiosk"
fi
args=(--no-first-run --no-default-browser-check "--user-data-dir=$profile")
monitor_url="${monitor_url%/}"
monitor_url+="/sign-in"; args+=(--kiosk --kiosk-printing)
exec "$chrome" "${args[@]}" "$monitor_url"
