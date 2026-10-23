#!/usr/bin/env bash
# Attndio Entrance Monitor setup (Firefox). Opens the printer page in a normal window.
# Firefox is detected automatically; no sudo is required.
set -euo pipefail
monitor_url=''
if [[ -z "$monitor_url" ]]; then
  read -r -p 'Paste the Attndio monitor URL (http or https): ' monitor_url
fi
if [[ ! "$monitor_url" =~ ^https?://[^[:space:]/@?#]+/[a-zA-Z]{2,3}(-[a-zA-Z0-9]+)*/monitor/[a-zA-Z0-9-]+/?$ ]]; then
  printf '%s\n' 'Use the monitor page address, without query parameters or /printer.' >&2
  exit 1
fi
firefox="${ATTNDIO_FIREFOX:-}"
if [[ -z "$firefox" ]]; then
  for candidate in firefox firefox-esr; do
    if command -v "$candidate" >/dev/null 2>&1; then
      firefox="$(command -v "$candidate")"
      break
    fi
  done
fi
if [[ -z "$firefox" || ! -x "$firefox" ]]; then
  printf '%s\n' 'Firefox was not found. Install it, or set ATTNDIO_FIREFOX to its executable.' >&2
  exit 1
fi
profile="${XDG_CONFIG_HOME:-$HOME/.config}/attndio-firefox/profile"
mkdir -p "$profile"
silent_value='false'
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

target="${monitor_url%/}"
target+="/sign-in?printer=1"
exec "$firefox" "${args[@]}" "$target"
