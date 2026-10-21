#!/usr/bin/env bash
# Arrivio Entrance Monitor setup. Opens the printer page in a normal window.
# Chrome/Chromium is detected automatically; no sudo is required.
set -euo pipefail
monitor_url=''
if [[ -z "$monitor_url" ]]; then
  read -r -p 'Paste the Arrivio monitor URL (http or https): ' monitor_url
fi
if [[ ! "$monitor_url" =~ ^https?://[^[:space:]/@?#]+/[a-zA-Z]{2,3}(-[a-zA-Z0-9]+)*/monitor/[a-zA-Z0-9-]+/?$ ]]; then
  printf '%s\n' 'Use the monitor page address, without query parameters or /printer.' >&2
  exit 1
fi
chrome="${ARRIVIO_CHROME:-}"
if [[ -z "$chrome" ]]; then
  for candidate in google-chrome google-chrome-stable chromium chromium-browser; do
    if command -v "$candidate" >/dev/null 2>&1; then
      chrome="$(command -v "$candidate")"
      break
    fi
  done
fi
if [[ -z "$chrome" || ! -x "$chrome" ]]; then
  printf '%s\n' 'Chrome/Chromium was not found. Install it, or set ARRIVIO_CHROME to its executable.' >&2
  exit 1
fi
profile="${XDG_CONFIG_HOME:-$HOME/.config}/arrivio-kiosk/chrome"
if [[ "$chrome" == /snap/bin/* ]]; then
  profile="$HOME/snap/chromium/common/arrivio-kiosk"
fi
args=(--no-first-run --no-default-browser-check "--user-data-dir=$profile")
monitor_url="${monitor_url%/}"
monitor_url+="/sign-in?printer=1"
exec "$chrome" "${args[@]}" "$monitor_url"
