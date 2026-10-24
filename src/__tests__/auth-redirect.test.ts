import { setCurrentLocale } from '@/lib/i18n/current';
import {
  monitorEmailMatchesQueue,
  monitorRedirectPath,
  safeRedirectPath,
  signInHref,
} from '@/lib/auth-redirect';

describe('sign-in redirect', () => {
  afterEach(() => setCurrentLocale('en'));

  it('keeps the original path and locale in the redirect param', () => {
    setCurrentLocale('es');
    expect(signInHref('/es/invitations')).toBe('/es/sign-in?redirect=%2Fes%2Finvitations');
  });

  it('falls back to home and rejects open redirects', () => {
    expect(signInHref(undefined)).toBe('/en/sign-in?redirect=%2F');
    expect(signInHref('//evil.example')).toBe('/en/sign-in?redirect=%2F');
    expect(signInHref('https://evil.example')).toBe('/en/sign-in?redirect=%2F');
    expect(safeRedirectPath('/en/owner/queues/1')).toBe('/en/owner/queues/1');
    expect(safeRedirectPath(['/es/invitations'])).toBe('/es/invitations');
    expect(safeRedirectPath('/')).toBe('/');
    expect(safeRedirectPath('//evil.example')).toBeNull();
    expect(safeRedirectPath('https://evil.example')).toBeNull();
    expect(safeRedirectPath(undefined)).toBeNull();
  });

  it('keeps the requested monitor locale and printer page for the same queue', () => {
    setCurrentLocale('en');
    const queueId = '26f9f585-0953-4ed8-b41a-6a13068245ec';
    expect(monitorRedirectPath(queueId, `/ru/monitor/${queueId}`)).toBe(`/ru/monitor/${queueId}`);
    expect(monitorRedirectPath(queueId, `/ru/monitor/${queueId}/printer`)).toBe(
      `/ru/monitor/${queueId}/printer`,
    );
    expect(monitorRedirectPath(queueId, `/ru/monitor/other-queue`)).toBe(`/en/monitor/${queueId}`);
    expect(monitorRedirectPath(queueId)).toBe(`/en/monitor/${queueId}`);
  });

  it('recognizes the monitor email generated for a queue', () => {
    const queueId = '26f9f585-0953-4ed8-b41a-6a13068245ec';
    expect(monitorEmailMatchesQueue('qm-26f9f585@attnd.io', queueId)).toBe(true);
    expect(monitorEmailMatchesQueue('QM-26F9F585@ARRIVIO.APP', queueId)).toBe(true);
    expect(monitorEmailMatchesQueue('qm-other@attnd.io', queueId)).toBe(false);
    expect(monitorEmailMatchesQueue(null, queueId)).toBe(false);
  });
});
