import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_SCHEME, BRAND_NAME, parseAppQr, rebrandUiResources } from '@/lib/brand';

it('aligns the native identity, web links and all configured assets', () => {
  const app = JSON.parse(readFileSync(join(process.cwd(), 'app.json'), 'utf8')).expo;
  expect(app.name).toBe(BRAND_NAME);
  expect(app.slug).toBe('attndio');
  expect(app.extra?.eas?.projectId).toBe('df0a99cb-dcc5-4a7a-9ac9-04b16ed5249c');
  expect(app.android.package).toBe('com.tanches.attndio');
  expect(app.ios.bundleIdentifier).toBe(app.android.package);
  expect(app.scheme).toBe(APP_SCHEME);
  expect(app.ios.associatedDomains).toContain('applinks:attnd.io');
  expect(app.android.intentFilters[0].data).toEqual([{ scheme: 'https', host: 'attnd.io' }]);
  const assetlinks = JSON.parse(
    readFileSync(join(process.cwd(), 'public/.well-known/assetlinks.json'), 'utf8'),
  );
  expect(assetlinks[0].target.package_name).toBe(app.android.package);
  expect(assetlinks[0].target.sha256_cert_fingerprints).toEqual([
    '99:ED:4D:91:46:31:1C:54:93:7F:37:93:C3:C5:EE:EE:36:98:81:1B:5A:02:50:9F:2F:C4:83:7A:DE:E8:4F:D8',
  ]);
  const assets = [
    app.icon,
    app.ios.icon,
    app.android.adaptiveIcon.foregroundImage,
    app.android.adaptiveIcon.monochromeImage,
    app.web.favicon,
    ...app.plugins
      .filter(Array.isArray)
      .map(
        (plugin: [string, { image?: string; icon?: string }]) => plugin[1].image ?? plugin[1].icon,
      )
      .filter(Boolean),
  ];
  for (const asset of assets) expect(existsSync(join(process.cwd(), asset))).toBe(true);
});

it.each([
  'scripts/discovery-artifacts.mjs',
  'backend/src/lib/discovery-publication.ts',
  'scripts/generate-web-seo.mjs',
  'src/components/seo-head.tsx',
  'src/app/[locale]/events/[id].tsx',
  'src/components/page-block-drag.web.tsx',
  'src/lib/kiosk-launcher.ts',
  'public/launchers/entrance-monitor-linux.sh',
  'public/launchers/entrance-monitor-setup-linux.sh',
  'public/launchers/entrance-monitor-windows.cmd',
  'public/launchers/entrance-monitor-setup-windows.cmd',
])('keeps release artifacts and their consumers on the current brand: %s', (file) => {
  const content = readFileSync(join(process.cwd(), file), 'utf8');
  // The publication verifier also contains stable database advisory-lock names.
  const releaseContent = content.replace(/arrivio:discovery:publish/g, 'database-lock');
  expect(releaseContent).not.toMatch(/arrivio/i);
});

it('inherits the linked EAS project through the dynamic Expo config', () => {
  const appJson = JSON.parse(readFileSync(join(process.cwd(), 'app.json'), 'utf8'));
  const resolveConfig = jest.requireActual('../../app.config.js');
  const config = resolveConfig({ config: appJson.expo });
  expect(config.slug).toBe('attndio');
  expect(config.extra.eas.projectId).toBe('df0a99cb-dcc5-4a7a-9ac9-04b16ed5249c');
});

it.each(['attndio'])(
  'reads booking and attendance QR codes using %s, including locale-prefixed tickets',
  (scheme) => {
    expect(parseAppQr(`${scheme}://verify/q1/code`, 'verify')).toEqual({
      id: 'q1',
      credential: 'code',
    });
    expect(parseAppQr(`${scheme}://en/verify/q1/code`, 'verify')).toEqual({
      id: 'q1',
      credential: 'code',
    });
    expect(parseAppQr(`${scheme}://pt-BR/verify/q1/code`, 'verify')).toEqual({
      id: 'q1',
      credential: 'code',
    });
    expect(parseAppQr(`${scheme}://attendance/o1/secret`, 'attendance')).toEqual({
      id: 'o1',
      credential: 'secret',
    });
  },
);

it.each([
  'arrivio://verify/q1/code',
  'other://verify/q1/code',
  'attndio://verify/q1/',
  'attndio://verify/q1/code/extra',
  'attndio://attendance/q1/code',
  'attndio://verify/q1/code?secret=other',
])('rejects malformed or unrelated ticket QR data: %s', (value) => {
  expect(parseAppQr(value, 'verify')).toBeNull();
});

it('rebrands old published resource values without mutating the draft or its keys', () => {
  const original = {
    app: { name: 'Arrivio', title: 'Abrir ARRIVIO', unchanged: 'Guardar' },
    nested: ['Arrivio Personal', 5],
    arrivioKey: 'Texto',
  };
  expect(rebrandUiResources(original)).toEqual({
    app: { name: 'attnd.io', title: 'Abrir attnd.io', unchanged: 'Guardar' },
    nested: ['attnd.io Personal', 5],
    arrivioKey: 'Texto',
  });
  expect(original.app.name).toBe('Arrivio');
});
