import app from '../../app.json';

it('keeps the support build on the existing attndio EAS project and native identity', () => {
  expect(app.expo.slug).toBe('attndio');
  expect(app.expo.extra.eas.projectId).toBe('df0a99cb-dcc5-4a7a-9ac9-04b16ed5249c');
  expect(app.expo.android.package).toBe('com.tanches.attndio');
  expect(app.expo.ios.bundleIdentifier).toBe('com.tanches.attndio');
  expect(app.expo.scheme).toBe('attndio');
});
