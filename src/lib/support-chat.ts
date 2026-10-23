import Constants from 'expo-constants';
import { requireOptionalNativeModule } from 'expo';
import { CRISP_WEBSITE_ID } from '@/lib/support-config';

let sdk: typeof import('crisp-sdk-react-native') | undefined;
let needsReset = false;

export const supportChat = {
  async show(_locale: string) {
    // The app renders its own persistent bubble on native. Do not import the
    // native SDK until the person opens chat.
  },
  async open(_locale: string) {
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
    if (needsReset) {
      sdk.resetSession();
      needsReset = false;
    }
    sdk.show();
  },
  reset() {
    if (sdk) sdk.resetSession();
    else needsReset = true;
  },
};
