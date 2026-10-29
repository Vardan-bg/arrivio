import Constants from 'expo-constants';
import { requireOptionalNativeModule } from 'expo';
import { CRISP_WEBSITE_ID } from '@/lib/support-config';
import { createSupportAccountSync } from '@/lib/support-account-sync';
import { supportVisitorId } from '@/lib/support-visitor';

let sdk: typeof import('crisp-sdk-react-native') | undefined;
let needsReset = false;
let activeIdentity: string | null | undefined;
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
    if (Constants.appOwnership === 'expo') throw new Error('support_build_required');
    if (!sdk) {
      // A development build can predate the dependency too. Probe without
      // invoking Crisp's throwing module loader (which triggers Metro's overlay).
      if (!requireOptionalNativeModule('ExpoCrispSdk')) {
        throw new Error('support_build_required');
      }
      // Lazy require keeps Expo Go and existing development builds bootable.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const loaded: typeof import('crisp-sdk-react-native') = require('crisp-sdk-react-native');
      loaded.configure(CRISP_WEBSITE_ID);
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
