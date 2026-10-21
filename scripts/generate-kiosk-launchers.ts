import fs from 'node:fs';
import path from 'node:path';
import { kioskLauncher } from '../src/lib/kiosk-launcher';

// Run from the repository root with the backend's installed tsx runner.
const directory = path.resolve('public/launchers');
fs.mkdirSync(directory, { recursive: true });
for (const platform of ['windows', 'linux'] as const) {
  const extension = platform === 'windows' ? 'cmd' : 'sh';
  for (const kind of ['setup', 'monitor'] as const) {
    const file = kioskLauncher(platform, '', undefined, kind);
    const prefix = kind === 'setup' ? 'entrance-monitor-setup' : 'entrance-monitor';
    fs.writeFileSync(path.join(directory, `${prefix}-${platform}.${extension}`), file.content);
  }
}
