# Service monitoring

The admin console's dedicated **System health** page is at
`/[locale]/(app)/admin/health`. It shows operational evidence rather than APIs
that merely answered: endpoint and worker checks, production issues, deployment
and workflow outcomes, database and sender-domain status, VPS capacity trends,
and verified-backup freshness and storage headroom. There is no user-facing
status page.

The root collector reads `/etc/attndio/api.env`, calls provider APIs concurrently
with 15-second request timeouts, and atomically writes a sanitized snapshot to
`/var/lib/attndio-monitoring/status.json`. It runs every two minutes with up to
ten seconds jitter. Usage endpoints are cached by source (15 minutes for
Cloudflare, Resend and Sentry; six hours for Servitro) so frequent health checks
do not repeatedly fetch historical usage. It keeps at most 720 samples from the
last 24 hours for service quota charts; Linux collectors also record disk,
memory and system-load samples. The API reads this file only after the platform-admin authorization
gate; it never returns credentials, raw provider bodies, issue contents or the
environment. Reports older than ten minutes are visibly stale.
Quota chart samples are added only when a provider usage API is actually refreshed;
flat periods do not duplicate cached readings as new observations.

Displayed signals:

- Healthchecks and UptimeRobot: each configured worker/endpoint, last state,
  and last ping/check age, plus configured checks/monitors compared with the
  published Free-plan allowance (20 and 50 respectively).
- Sentry: unresolved production issue count (capped at 100; shown as `100+`
  when the API limit is reached), plus last-30-day errors, spans and log items.
  Log bytes are compared with the published 5 GB allowance. This is a rolling
  30-day usage estimate, not the account's billing-period meter.
- Cloudflare Pages: latest production deployment result and relative time, plus
  deployment records from the current UTC month compared with the published
  Free-plan 500-build allowance. Deployment records are a proxy for builds, not
  Cloudflare's billing counter.
- Supabase: production project health state.
- Resend: verification state of the `attnd.io` sending domain (not proof of
  inbox delivery), plus API-listed email counts today and this UTC month
  compared with the Free-plan 100/day and 3,000/month allowances. The API list
  is an estimate, not a billing report; recipients and subjects are discarded.
- GitHub Actions: recent run results and the monitoring token's expiry age.
- Servitro: provisioned vCPU, memory, disk and monthly network cap from
  `GET /api/server`. Its documented API response does not include live CPU,
  memory, disk utilization or used network traffic; no utilization bar is
  fabricated.
- VPS: used/free disk and memory, one-minute load average, uptime and 24-hour
  trends. Disk turns amber at 80% used and red at 90%; memory at 85% and 95%;
  load per vCPU at 1× and 2×.
- Backups in Cloudflare R2: time since last verified backup and the Restic
  repository size. Cloudflare R2 Analytics API also supplies the largest
  observed size for the `attndio-backups` bucket during this month and Class A/B
  request counts against the published 10 GB-month, 1 million and 10 million
  free allowances. The bucket-size bar is an observed-size estimate, **not**
  billed GB-month: storage billing uses monthly average daily peaks and may
  include other buckets. Only documented operation types are classified;
  unclassified requests are shown separately and excluded from A/B bars.
  When unclassified requests exist, the A/B usage bars are marked as estimates
  because those requests may belong to either request class.
  Storage turns amber at 80% of its reference allowance and red at 100%. A
  backup age of 26–30 hours is amber; failed or older than 30 hours is red.

Quota bars compare current observations with published Free allowances; they
are not a claim that the account is currently on a Free plan or an invoice
balance. The API does not expose a verified Supabase plan/usage figure here.
Supabase's Prometheus Metrics API is not enabled in the collector: the current
configured key did not authenticate against the production project endpoint.
Only add a project Secret API key after confirming the exact project and
accepting that it is a service-role credential, not read-only.

The collector does not query Expo/EAS, Crisp or Cloudflare DNS: those API reads
prove access or existence only, not native delivery, a support conversation or
DNS correctness. R2 is measured directly through its GraphQL Analytics API.
An error reading an actionable signal is shown as unavailable, not as proof
that the provider is down. Unconfigured API access is not rendered as healthy or
failing.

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

See SERVICE_INVENTORY.md for credential scopes and the
GitHub token renewal date (2026-12-07). New access keys must be saved locally
first, verified, then installed in root-only production configuration. Rotate
credentials separately from the dashboard release. Never use the UI to expose,
copy, regenerate or mutate provider secrets.

Resend status uses RESEND_MONITORING_API_KEY when provided, preserving the existing RESEND_API_KEY used for transactional sending. This management credential may have broader rights because the provider does not offer a dedicated read-only key.
