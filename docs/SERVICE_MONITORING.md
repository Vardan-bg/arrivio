# Service monitoring

The platform-admin Overview shows a read-only service report with provider
connection states, heartbeat and uptime checks, unresolved production issue count,
GitHub runs and token expiry. No user-facing status page is published.

The root collector reads /etc/attndio/api.env, calls provider APIs concurrently
with 15-second request timeouts, and atomically writes a sanitized snapshot to
/var/lib/attndio-monitoring/status.json. It runs every two minutes with up to ten
seconds jitter. The API reads this file only after the existing platform-admin
authorization gate; it never returns credentials, raw provider bodies, issue
contents or the environment. Reports older than ten minutes are visibly stale.

A successful API read is labeled Connected, not a claim of complete service
health. A down check, unresolved production issue, failed recent workflow,
unhealthy project, unverified sending domain, low disk or stale/failed backup
requires attention. Grace is waiting within the configured heartbeat allowance;
paused/new checks are explicitly shown. A collector exception is a failed check,
not proof that the provider is down. Missing access is Not connected.

The report covers Healthchecks, UptimeRobot, Sentry, Cloudflare DNS/Pages/R2,
Supabase production, Servitro account access, Resend domain verification, Crisp
workspace access, GitHub Actions and Expo project access. On the Linux host it
also includes free disk/memory, CPU load and verified backup freshness. Expo
project access is not a build/push delivery check; Crisp workspace access is not
an end-to-end conversation test; Resend domain verification does not prove inbox
delivery. Billing APIs and mail reading are not yet collected.

## Local verification

From the repository root:

```powershell
node scripts/service-monitoring.mjs backend/.env.production.local .tmp/service-monitoring.json
```

For a local API preview, set SERVICE_MONITORING_STATUS_FILE to the absolute path
of that report in the local backend environment and restart the backend. Keep
the client and backend on the same data plane. Do not copy production API secrets
into the client env or EXPO_PUBLIC variables.

## Production installation

Copy scripts/service-monitoring.mjs and scripts/ops/{install-monitoring.mjs,
attndio-monitoring.service,attndio-monitoring.timer} to a root-readable staging
directory preserving the scripts/ops relative structure. Run:

```sh
sudo node scripts/ops/install-monitoring.mjs
sudo systemctl status attndio-monitoring.timer
sudo systemctl start attndio-monitoring.service
```

The installer preserves the API service and its configuration. Collector code
lives under /opt/attndio/ops/monitoring independently of API release directories.
The state directory is root:attndio, mode 2750; the setgid bit preserves the API
group on atomic replacement files. The systemd service uses a read-only filesystem
except its state directory. The snapshot has no credentials. Disabling the timer
stops new reports; the UI then becomes stale without fabricating healthy results.

The backup drop-in sends its separate Healthchecks ping only after a successful
verified backup. It does not depend on this collector, and existing UptimeRobot
checks keep running if the VPS or this collector disappears. Alerts and a live
agent response are separate mechanisms; this dashboard does not autonomously
start an assistant session or repair services.

See SERVICE_INVENTORY.md for credential scopes, pending service access and the
GitHub token renewal date (2026-12-07). New access keys must be saved locally
first, verified, then installed in root-only production configuration. Rotate
credentials separately from the dashboard release. Never use the UI to expose,
copy, regenerate or mutate provider secrets.

Resend status uses RESEND_MONITORING_API_KEY when provided, preserving the existing RESEND_API_KEY used for transactional sending. This management credential may have broader rights because the provider does not offer a dedicated read-only key.

