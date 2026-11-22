import type { ExpoConfig } from '@expo/config-types';

const app = jest.requireActual<{ expo: ExpoConfig }>('../../app.json');
const resolveConfig =
  jest.requireActual<(input: { config: ExpoConfig }) => ExpoConfig>('../../app.config.js');
const config = resolveConfig({ config: app.expo });
const { setAndroidOrientation } = jest.requireActual<
  typeof import('@expo/config-plugins/build/android/Orientation')
>('@expo/config-plugins/build/android/Orientation');
const { setOrientation } = jest.requireActual<
  typeof import('@expo/config-plugins/build/ios/Orientation')
>('@expo/config-plugins/build/ios/Orientation');
const withOptionalScreenPortrait = jest.requireActual<
  (input: ExpoConfig) => ExpoConfig & { mods: { android: { manifest: Function } } }
>('../../plugins/with-optional-screen-portrait');

it('leaves orientation unlocked in the resolved app config', () => {
  expect(config.orientation).toBe('default');
});

function applyOptionalScreenPortrait(usesFeatures: unknown[]) {
  const pluginConfig = withOptionalScreenPortrait({ name: 'test', slug: 'test' });
  const manifest = {
    $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
    'uses-feature': usesFeatures,
  };
  pluginConfig.mods.android.manifest({
    ...pluginConfig,
    modResults: { manifest },
  });
  return manifest['uses-feature'];
}

it('marks the bundled ML Kit portrait scanner feature optional', () => {
  expect(applyOptionalScreenPortrait([])).toEqual([
    {
      $: {
        'android:name': 'android.hardware.screen.portrait',
        'android:required': 'false',
      },
    },
  ]);
});

it('keeps an existing portrait feature declaration optional', () => {
  expect(
    applyOptionalScreenPortrait([
      {
        $: {
          'android:name': 'android.hardware.screen.portrait',
          'android:required': 'true',
        },
      },
    ]),
  ).toEqual([
    {
      $: {
        'android:name': 'android.hardware.screen.portrait',
        'android:required': 'false',
      },
    },
  ]);
});

it('removes the Android portrait lock when generating native configuration', () => {
  const activity = {
    $: { 'android:name': '.MainActivity', 'android:screenOrientation': 'portrait' },
  };
  setAndroidOrientation(config, {
    manifest: {
      $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
      queries: [],
      application: [{ $: { 'android:name': '.MainApplication' }, activity: [activity] }],
    },
  });
  expect(activity.$['android:screenOrientation']).toBe('unspecified');
});

it('allows portrait and both landscape directions on iOS', () => {
  const plist = setOrientation(config, {});
  expect(plist.UISupportedInterfaceOrientations).toEqual(
    expect.arrayContaining([
      'UIInterfaceOrientationPortrait',
      'UIInterfaceOrientationLandscapeLeft',
      'UIInterfaceOrientationLandscapeRight',
    ]),
  );
});
