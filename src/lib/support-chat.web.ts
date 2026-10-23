import { Crisp } from 'crisp-sdk-web';
import { CRISP_WEBSITE_ID } from '@/lib/support-config';

let configured = false;
let needsReset = false;

export const supportChat = {
  async show(locale: string) {
    if (typeof window === 'undefined') return;
    if (!configured) {
      Crisp.configure(CRISP_WEBSITE_ID, { autoload: false, locale });
      configured = true;
    }
    // session.reset() is a no-op before injection. Queue it after load(), before
    // opening, so a stored conversation from another account cannot be shown.
    Crisp.load();
    if (needsReset) {
      Crisp.session.reset();
      needsReset = false;
    }
    Crisp.chat.show();
  },
  async open(locale: string) {
    await supportChat.show(locale);
    Crisp.chat.open();
  },
  reset() {
    if (configured) {
      Crisp.chat.close();
      Crisp.session.reset();
    } else {
      needsReset = true;
    }
  },
};
