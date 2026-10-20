import { setCurrentLocale } from '@/lib/i18n/current';
import { safeRedirectPath, signInHref } from '@/lib/auth-redirect';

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
});
