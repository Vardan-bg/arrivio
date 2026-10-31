// AsyncStorage has no native module under jest; use the library's mock.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// The app now requires an explicit API origin (no localhost fallback in the
// bundle). Jest does not load Expo `.env` files, so provide the test value.
process.env.EXPO_PUBLIC_API_URL ??= 'http://localhost:3000';
