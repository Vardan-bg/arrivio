import { storage } from '@/lib/storage';
let visitor: Promise<string> | undefined;
/** Anonymous support identity is installation/browser scoped; signed-in preferences use the account. */
export function supportVisitorId(): Promise<string> {
  visitor ??= (async () => {
    const saved = await storage.get('support.visitor');
    if (saved && /^[A-Za-z0-9_-]{20,80}$/.test(saved)) return saved;
    const id =
      'visitor_' +
      Date.now().toString(36) +
      '_' +
      Array.from({ length: 4 }, () => Math.random().toString(36).slice(2)).join('');
    await storage.set('support.visitor', id);
    return id;
  })();
  return visitor;
}
