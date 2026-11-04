import fs from 'node:fs';
import path from 'node:path';
import { kioskLauncher, pairedKioskLauncher } from '@/lib/kiosk-launcher';

const url = 'https://pc.example:8092/en/monitor/queue-123';

it.each(['windows', 'linux'] as const)(
  'builds a monitor launcher that opens the console in kiosk mode for %s',
  (platform) => {
    const file = kioskLauncher(platform, url, undefined, 'monitor');
    expect(file.filename).toBe(
      platform === 'windows' ? 'Entrance Monitor.cmd' : 'Entrance Monitor.sh',
    );
    expect(file.content).toContain(url);
    expect(file.content).toContain('/sign-in');
    expect(file.content).toContain('--kiosk');
    expect(file.content).toContain('--kiosk-printing');
    expect(file.content).toContain('--user-data-dir=');
    expect(file.content).not.toContain('--setup');
    expect(file.content).not.toContain('sign-in?printer=1');
    expect(file.content).not.toContain('--no-sandbox');
  },
);

it.each(['windows', 'linux'] as const)(
  'builds a setup launcher that opens the printer page in a normal window for %s',
  (platform) => {
    const file = kioskLauncher(platform, url, undefined, 'setup');
    expect(file.filename).toBe(
      platform === 'windows' ? 'Entrance Monitor Setup.cmd' : 'Entrance Monitor Setup.sh',
    );
    expect(file.content).toContain(url);
    expect(file.content).toContain('sign-in?printer=1');
    expect(file.content).not.toContain('--kiosk');
    expect(file.content).not.toContain('--kiosk-printing');
    expect(file.content).not.toContain('--setup');
    expect(file.content).not.toContain('--no-sandbox');
  },
);

it.each(['windows', 'linux'] as const)(
  'builds Firefox setup and monitor launchers without a preview flash for %s',
  (platform) => {
    const ext = platform === 'windows' ? 'cmd' : 'sh';
    const profile = platform === 'windows' ? 'AttndioFirefox' : 'attndio-firefox';
    const monitor = kioskLauncher(platform, url, undefined, 'monitor', 'firefox');
    expect(monitor.filename).toBe(`Entrance Monitor (Firefox).${ext}`);
    expect(monitor.content).toContain(url);
    expect(monitor.content).toContain('/sign-in');
    expect(monitor.content).not.toContain('sign-in?printer=1');
    expect(monitor.content).toContain('print.always_print_silent');
    expect(monitor.content).toContain(profile);
    expect(monitor.content).toContain('ATTNDIO_FIREFOX');
    expect(monitor.content).toContain(
      platform === 'windows' ? "$silentValue = 'true'" : "silent_value='true'",
    );
    expect(monitor.content).toContain(
      platform === 'windows' ? "$firefoxArgs += '-kiosk'" : 'args+=(-kiosk)',
    );
    expect(monitor.content).not.toContain('PrintingPaperSizeDefault');
    expect(monitor.content).not.toContain('PrintHeaderFooter');

    const setup = kioskLauncher(platform, url, undefined, 'setup', 'firefox');
    expect(setup.filename).toBe(`Entrance Monitor Setup (Firefox).${ext}`);
    expect(setup.content).toContain('sign-in?printer=1');
    expect(setup.content).toContain(
      platform === 'windows' ? "$silentValue = 'false'" : "silent_value='false'",
    );
    expect(setup.content).not.toContain(
      platform === 'windows' ? "$firefoxArgs += '-kiosk'" : 'args+=(-kiosk)',
    );
  },
);

it.each(['windows', 'linux'] as const)(
  'does not change print defaults without a saved size: %s',
  (platform) => {
    const { content } = kioskLauncher(platform, url);
    expect(content).not.toContain('PrintingPaperSizeDefault');
    expect(content).not.toContain('PrintHeaderFooter');
    expect(content).not.toContain('print_preview_sticky_settings');
  },
);

it.each(['windows', 'linux'] as const)(
  'embeds the saved paper size as a Chrome default-page policy for %s',
  (platform) => {
    for (const kind of ['monitor', 'setup'] as const) {
      const { content } = kioskLauncher(platform, url, { widthMm: 50.8, heightMm: 88.9 }, kind);
      expect(content).toContain('50800');
      expect(content).toContain('88900');
      expect(content).toContain('PrintHeaderFooter');
      expect(content).not.toMatch(/arrivio/i);
      expect(content).toContain(platform === 'windows' ? 'AttndioKiosk' : 'attndio-kiosk');
      if (platform === 'windows') {
        expect(content).toContain('HKCU:\\Software\\Policies\\Google\\Chrome');
        expect(content).toContain("'PrintingPaperSizeDefault'");
        expect(content).toContain("'PrintHeaderFooter' -Value 0 -PropertyType DWord");
        expect(content).toContain('print_preview_sticky_settings');
        expect(content).toContain('mediaSize');
      } else {
        expect(content).toContain('attndio-printing.json');
        expect(content).toContain('"PrintHeaderFooter":false');
      }
    }
  },
);

it('ignores unusable paper dimensions in the launcher', () => {
  const { content } = kioskLauncher('windows', url, { widthMm: 0, heightMm: 100 });
  expect(content).not.toContain('PrintingPaperSizeDefault');
  expect(
    kioskLauncher('windows', url, { widthMm: 50.8, heightMm: 88.9 }, 'monitor', 'firefox').content,
  ).not.toContain('PrintingPaperSizeDefault');
});

it('detects Chrome from standard Windows installations, registry and PATH', () => {
  const { content } = kioskLauncher('windows', url);
  expect(content).toContain('ProgramFiles');
  expect(content).toContain('LOCALAPPDATA');
  expect(content).toContain('App Paths\\chrome.exe');
  expect(content).toContain('Get-Command chrome.exe');
  expect(content).not.toMatch(/Stop-Process|reg add|ExecutionPolicy Bypass/i);
  expect(content).toContain("$target = $uri.AbsoluteUri.TrimEnd('/')");
  expect(content).toContain("$arguments += @('--kiosk','--kiosk-printing')");
  expect(kioskLauncher('windows', url, undefined, 'setup').content).toContain(
    "$target += '/sign-in?printer=1'",
  );
});

it('finds Chrome/Chromium on Linux, quotes paths and uses a separate profile', () => {
  const { content } = kioskLauncher('linux', url, undefined, 'monitor');
  expect(content).toContain('google-chrome google-chrome-stable chromium chromium-browser');
  expect(content).toContain('exec "$chrome" "${args[@]}" "$monitor_url"');
  expect(content).toContain('/snap/bin/');
  expect(content).toContain('monitor_url="${monitor_url%/}"');
  expect(content).not.toContain('--setup');
  expect(content).toContain('args+=(--kiosk --kiosk-printing)');
  expect(content).not.toContain('sign-in?printer=1');
  expect(content).not.toMatch(/^\s*(sudo|killall|pkill|eval)\b/m);
  expect(kioskLauncher('linux', url, undefined, 'setup').content).toContain(
    'monitor_url+="/sign-in?printer=1"',
  );
});

it.each([
  'javascript:alert(1)',
  'https://user:password@host/en/monitor/q1',
  'https://host/en/monitor/q1?token=private',
  'https://host/en/monitor/q1#private',
  'https://host/en/owner/q1',
  'https://host/en/monitor/evil"&calc',
])('rejects non-monitor URLs and embedded credentials: %s', (value) => {
  expect(() => kioskLauncher('windows', value)).toThrow();
  expect(() => kioskLauncher('linux', value)).toThrow();
});

it.each(['windows', 'linux'] as const)(
  'keeps generic downloadable files synchronized: %s',
  (platform) => {
    const ext = platform === 'windows' ? 'cmd' : 'sh';
    for (const kind of ['monitor', 'setup'] as const) {
      for (const browser of ['firefox', 'chrome'] as const) {
        const prefix = kind === 'setup' ? 'entrance-monitor-setup' : 'entrance-monitor';
        const browserPart = browser === 'firefox' ? '-firefox' : '';
        const file = path.join(
          process.cwd(),
          'public',
          'launchers',
          `${prefix}${browserPart}-${platform}.${ext}`,
        );
        expect(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')).toBe(
          kioskLauncher(platform, '', undefined, kind, browser).content.replace(/\r\n/g, '\n'),
        );
      }
    }
  },
);

it.each(['windows', 'linux'] as const)(
  'preserves setup/fullscreen printing and preselects purpose on %s',
  (platform) => {
    for (const browser of ['chrome', 'firefox'] as const)
      for (const scope of ['terminal', 'display'] as const) {
        const setup = pairedKioskLauncher(
          platform,
          url,
          scope,
          { widthMm: 80, heightMm: 150 },
          'setup',
          browser,
        );
        const run = pairedKioskLauncher(
          platform,
          url,
          scope,
          { widthMm: 80, heightMm: 150 },
          'monitor',
          browser,
        );
        expect(setup.content).toContain(
          `/en/device?scope=${scope}&queue=queue-123&persistent=1&printer=1`,
        );
        expect(run.content).toContain(`/en/device?scope=${scope}&queue=queue-123&persistent=1`);
        expect(run.content).toContain(browser === 'firefox' ? '-kiosk' : '--kiosk');
        expect(run.content).not.toContain('/sign-in');
        expect(setup.content).not.toContain('/sign-in');
        expect(setup.content).not.toMatch(/^\s*;/m);
        expect(run.content).not.toMatch(/^\s*;/m);
        expect(run.filename).toContain(scope === 'terminal' ? 'Entrance Terminal' : 'Call Display');
      }
  },
);
it('rejects credentials, arbitrary paths and query strings in scoped launcher inputs', () => {
  for (const target of [
    'https://user:secret@example.com/en/monitor/q',
    'https://example.com/en/device?token=secret',
    'https://example.com/en/monitor/q?x=1',
  ])
    expect(() => pairedKioskLauncher('windows', target, 'terminal')).toThrow();
});
