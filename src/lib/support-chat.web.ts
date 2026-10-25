import { Crisp } from 'crisp-sdk-web';
import { CRISP_WEBSITE_ID } from '@/lib/support-config';
import { createSupportAccountSync } from '@/lib/support-account-sync';
import { supportVisitorId } from '@/lib/support-visitor';

let configured = false;
let needsReset = false;
const accountSync = createSupportAccountSync({
  sessionId: () => (configured ? Crisp.session.getIdentifier() : null),
  setToken: (token) => {
    if (configured) Crisp.session.setData({ 'attndio-context': token });
  },
  visitorId: supportVisitorId,
  setLanguageToken: (token) => {
    if (configured) Crisp.session.setData({ 'attndio-language': token });
  },
});

export const supportChat = {
  async show(locale: string) {
    if (typeof window === 'undefined') return;
    accountSync.setLocale(locale);
    if (!configured) {
      Crisp.configure(CRISP_WEBSITE_ID, { autoload: false, locale });
      configured = true;
      Crisp.session.onLoaded(() => {
        void accountSync.refresh();
      });
    }
    // session.reset() is a no-op before injection. Queue it after load(), before
    // opening, so a stored conversation from another account cannot be shown.
    Crisp.load();
    if (needsReset) {
      Crisp.session.reset();
      needsReset = false;
    }
    Crisp.chat.show();
    void accountSync.refresh();
  },
  async open(locale: string) {
    await supportChat.show(locale);
    Crisp.chat.open();
  },
  reset() {
    accountSync.reset();
    if (configured) {
      Crisp.chat.close();
      Crisp.session.reset();
    } else {
      needsReset = true;
    }
  },
  syncAccount: accountSync.start,
};
