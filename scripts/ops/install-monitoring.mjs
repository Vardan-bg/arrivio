import { mkdir, copyFile, chmod } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
if (process.platform !== 'linux' || process.getuid() !== 0)
  throw new Error('Run as root on production Linux');
const source = process.argv[2]
  ? resolve(process.argv[2])
  : resolve(dirname(fileURLToPath(import.meta.url)), '..');
await mkdir('/opt/attndio/ops/monitoring', { recursive: true, mode: 0o755 });
await mkdir('/var/lib/attndio-monitoring', { recursive: true, mode: 0o750 });
execFileSync('chown', ['root:attndio', '/var/lib/attndio-monitoring']);
await chmod('/var/lib/attndio-monitoring', 0o2750);
await copyFile(
  join(source, 'service-monitoring.mjs'),
  '/opt/attndio/ops/monitoring/service-monitoring.mjs',
);
await chmod('/opt/attndio/ops/monitoring/service-monitoring.mjs', 0o644);
for (const name of ['attndio-monitoring.service', 'attndio-monitoring.timer']) {
  await copyFile(join(source, 'ops', name), '/etc/systemd/system/' + name);
  await chmod('/etc/systemd/system/' + name, 0o644);
}
execFileSync('systemctl', ['daemon-reload']);
execFileSync('systemctl', ['enable', '--now', 'attndio-monitoring.timer']);
execFileSync('systemctl', ['start', 'attndio-monitoring.service']);
console.log('Monitoring collector installed and initial report collected');
