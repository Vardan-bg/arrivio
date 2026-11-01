import Constants from 'expo-constants';
import { requireOptionalNativeModule } from 'expo';
import { CRISP_WEBSITE_ID } from '@/lib/support-config';
import { createSupportAccountSync } from '@/lib/support-account-sync';
import { supportVisitorId } from '@/lib/support-visitor';

let sdk: typeof import('crisp-sdk-react-native') | undefined;
let needsReset = false;
let activeIdentity: string | null | undefined;

/**
 * The Crisp Android SDK keeps strong references to the event/logger bridges of
 * the first module instance that registered them, and `removeLogger` does not
 * exist. After a JS reload that bridge points at the previous runtime, whose
 * expo module registry is already empty, so the first native call can fail with:
 *   IllegalArgumentException: Cannot create an event emitter for module class
 *   expo.modules.crispsdk.ExpoCrispSdkModule that isn't present in the module
 *   registry. Available modules: [].
 * Whether it does depends on whether the stale bridge already emitted before the
 * reload, so this is intermittent. A rebuilt app recovers; this maps the cause to
 * an honest "restart the app" instead of a generic unavailable message.
 */
function isStaleNativeModuleError(error: unknown) {
  return /isn't present in the module registry/i.test((error as Error)?.message ?? '');
}

const accountSync = createSupportAccountSync({
  sessionId: () => sdk?.getSessionIdentifier() ?? null,
  setToken: (token) => sdk?.setSessionString('attndio-context', token),
  visitorId: supportVisitorId,
  setLanguageToken: (token) => sdk?.setSessionString('attndio-language', token),
});

export const supportChat = {
  async show(locale: string) {
    accountSync.setLocale(locale);
    // The app renders its own persistent bubble on native. Do not import the
    // native SDK until the person opens chat.
  },
  async open(locale: string) {
    accountSync.setLocale(locale);
    // Reason codes keep the failure diagnosable: the UI shows one localized
    // sentence, so "chat unavailable" alone cannot tell an Expo Go session
    // (no native module is possible there) from an installed build that
    // predates the module or from a failed identity request.
    if (Constants.appOwnership === 'expo') throw new Error('support_build_required:expo-go');
    if (!sdk) {
      // A development build can predate the dependency too. Probe without
      // invoking Crisp's throwing module loader (which triggers Metro's overlay).
      if (!requireOptionalNativeModule('ExpoCrispSdk')) {
        throw new Error('support_build_required:no-native-module');
      }
      // Lazy require keeps Expo Go and existing development builds bootable.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const loaded: typeof import('crisp-sdk-react-native') = require('crisp-sdk-react-native');
      try {
        loaded.configure(CRISP_WEBSITE_ID);
      } catch (error) {
        if (isStaleNativeModuleError(error)) throw new Error('support_restart_required');
        throw error;
      }
      sdk = loaded;
    }
    const identity = await accountSync.identity();
    const token = identity?.token ?? null;
    const identityChanged = activeIdentity !== undefined && activeIdentity !== token;
    sdk.setTokenId(token);
    if (needsReset || identityChanged || (activeIdentity === undefined && token !== null)) {
      sdk.resetSession();
      needsReset = false;
    }
    activeIdentity = token;
    if (identity?.email) sdk.setUserEmail(identity.email);
    sdk.show();
    void accountSync.refresh();
  },
  hide() {
    accountSync.stop();
  },
  reset() {
    accountSync.reset();
    if (sdk) {
      sdk.setTokenId(null);
      activeIdentity = null;
      sdk.resetSession();
    } else needsReset = true;
  },
  syncAccount: accountSync.start,
};
