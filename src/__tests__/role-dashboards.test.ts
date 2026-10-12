import { setCurrentLocale } from '@/lib/i18n/current';
import { dashboardForRole } from '@/lib/role-dashboards';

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
