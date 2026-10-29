import { Crisp } from 'crisp-sdk-web';
import { CRISP_WEBSITE_ID } from '@/lib/support-config';
import { createSupportAccountSync } from '@/lib/support-account-sync';
import { supportVisitorId } from '@/lib/support-visitor';

let configured = false;
let visibilityRevision = 0;
let visible = false;
let needsReset = false;
let activeIdentity: string | null | undefined;
let activeEmail: string | null = null;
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
    const expectedVisibility = ++visibilityRevision;
    visible = true;
    accountSync.setLocale(locale);
    if (!configured) {
      Crisp.configure(CRISP_WEBSITE_ID, { autoload: false, locale });
      configured = true;
      Crisp.session.onLoaded(() => {
        if (!visible) {
          Crisp.chat.close();
          Crisp.chat.hide();
          return;
        }
        // Restoring/resetting a session may replace metadata queued before it loaded.
        if (activeEmail) Crisp.user.setEmail(activeEmail);
        void accountSync.refresh();
      });
    }
    const identity = await accountSync.identity();
    if (!visible || visibilityRevision !== expectedVisibility) return;
    const token = identity?.token ?? null;
    const identityChanged = activeIdentity !== undefined && activeIdentity !== token;
    Crisp.setTokenId(token ?? undefined);
    activeIdentity = token;
    activeEmail = identity?.email ?? null;
    // session.reset() is a no-op before injection. Queue it after load(), before
    // opening, so a stored conversation from another account cannot be shown.
    Crisp.load();
    if (needsReset || identityChanged) {
      Crisp.session.reset();
      needsReset = false;
    }
    if (activeEmail) Crisp.user.setEmail(activeEmail);
    Crisp.chat.show();
    void accountSync.refresh();
  },
  async open(locale: string) {
    await supportChat.show(locale);
    if (visible) Crisp.chat.open();
  },
  hide() {
    visible = false;
    visibilityRevision++;
    accountSync.stop();
    if (configured) {
      Crisp.chat.close();
      Crisp.chat.hide();
    }
  },
  reset() {
    activeEmail = null;
    accountSync.reset();
    if (configured) {
      Crisp.chat.close();
      Crisp.setTokenId();
      activeIdentity = null;
      Crisp.session.reset();
    } else {
      needsReset = true;
    }
  },
  syncAccount: accountSync.start,
};
