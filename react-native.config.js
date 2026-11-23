/**
 * iOS is intentionally excluded from Firebase Analytics until the project has a
 * `GoogleService-Info.plist` (only the Android app is registered in Firebase
 * today). Autolinking the iOS modules without that file makes the app fail at
 * startup. Remove the `ios: null` entries once the plist is added.
 */
module.exports = {
  dependencies: {
    '@react-native-firebase/app': { platforms: { ios: null } },
    '@react-native-firebase/analytics': { platforms: { ios: null } },
  },
};
