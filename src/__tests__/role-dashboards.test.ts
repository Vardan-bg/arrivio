import { setCurrentLocale } from '@/lib/i18n/current';
import { dashboardForRole, signOutLanding } from '@/lib/role-dashboards';

/**
 * Regression: the role→dashboard map used to be a module-level constant, so
 * `lhref()` froze the default locale at import time and every role switch sent
 * the user to `/en/...` (which also flips the whole UI to English through the
 * `[locale]` layout's URL-driven locale).
 */
describe('role dashboards', () => {
  afterEach(() => setCurrentLocale('en'));

  it('builds routes from the locale at call time', () => {
    setCurrentLocale('hy');
    expect(dashboardForRole('owner')).toBe('/hy/owner');
    expect(dashboardForRole('operator')).toBe('/hy/operator');
    expect(dashboardForRole('reviewer')).toBe('/hy/admin/orgs');
    expect(dashboardForRole('user')).toBe('/hy');
    expect(dashboardForRole('monitor')).toBe('/hy');
  });

  it('follows a locale change after import', () => {
    setCurrentLocale('hy');
    expect(dashboardForRole('owner')).toBe('/hy/owner');
    setCurrentLocale('ru');
    expect(dashboardForRole('owner')).toBe('/ru/owner');
  });
});

/**
 * Regression: sign-out used the persisted `activeView`, so a multi-role account
 * on the public/user pages was sent to the owner/operator sign-in. The landing
 * is decided by the current area instead.
 */
describe('sign-out landing', () => {
  afterEach(() => setCurrentLocale('en'));

  it('sends the user pages to the home page, whatever roles the account has', () => {
    setCurrentLocale('en');
    expect(signOutLanding('/en')).toBe('/en');
    expect(signOutLanding('/en/events/abc')).toBe('/en');
    expect(signOutLanding('/en/user/watches')).toBe('/en');
  });

  it('keeps the owner and operator areas on their own sign-in', () => {
    setCurrentLocale('en');
    expect(signOutLanding('/en/owner')).toBe('/en/owner/sign-in');
    expect(signOutLanding('/en/owner/queues/1')).toBe('/en/owner/sign-in');
    expect(signOutLanding('/en/organizations/1')).toBe('/en/owner/sign-in');
    expect(signOutLanding('/en/operator')).toBe('/en/operator/sign-in');
  });

  it('builds routes from the locale at call time', () => {
    setCurrentLocale('hy');
    expect(signOutLanding('/hy/owner')).toBe('/hy/owner/sign-in');
    expect(signOutLanding('/hy')).toBe('/hy');
  });
});
