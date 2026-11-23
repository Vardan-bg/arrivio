import { setCurrentLocale } from '@/lib/i18n/current';
import {
  availableRolesFor,
  dashboardForRole,
  roleForPath,
  signOutLanding,
} from '@/lib/role-dashboards';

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
    expect(dashboardForRole('user')).toBe('/hy/');
    expect(dashboardForRole('monitor')).toBe('/hy/');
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
    expect(signOutLanding('/en')).toBe('/en/');
    expect(signOutLanding('/en/events/abc')).toBe('/en/');
    expect(signOutLanding('/en/user/watches')).toBe('/en/');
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
    expect(signOutLanding('/hy')).toBe('/hy/');
  });
});

/**
 * The view follows the area the visitor opened: an owner landing on the user
 * home (`/en`) is in the user view, not the persisted owner view.
 */
describe('role for path', () => {
  afterEach(() => setCurrentLocale('en'));

  it('treats the home and public pages as the user view', () => {
    setCurrentLocale('en');
    expect(roleForPath('/en')).toBe('user');
    expect(roleForPath('/en/browse')).toBe('user');
    expect(roleForPath('/en/queues/1')).toBe('user');
    expect(roleForPath('/en/events/abc')).toBe('user');
    expect(roleForPath('/en/user/watches')).toBe('user');
  });

  it('maps each area route to its role', () => {
    setCurrentLocale('en');
    expect(roleForPath('/en/owner')).toBe('owner');
    expect(roleForPath('/en/owner/queues/1')).toBe('owner');
    expect(roleForPath('/en/organizations/1')).toBe('owner');
    expect(roleForPath('/en/create-org')).toBe('user');
    expect(roleForPath('/en/invitations')).toBe('owner');
    expect(roleForPath('/en/queues/create')).toBe('owner');
    expect(roleForPath('/en/operator')).toBe('operator');
    expect(roleForPath('/en/admin/orgs')).toBe('reviewer');
    expect(roleForPath('/en/admin/indexing')).toBe('reviewer');
    expect(roleForPath('/en/monitor/abc')).toBe('monitor');
  });

  it('is locale-aware', () => {
    setCurrentLocale('hy');
    expect(roleForPath('/hy/owner')).toBe('owner');
    expect(roleForPath('/hy')).toBe('user');
  });
});

/**
 * Every account, whatever its role flags, is a user: `user` is always available
 * (also the prerequisite for switching back to the user view from any area).
 */
describe('available roles', () => {
  it('always includes the user view', () => {
    expect(availableRolesFor({ is_queue_owner: false, is_operator: false })).toEqual(['user']);
    expect(availableRolesFor({ is_queue_owner: true, is_operator: false })[0]).toBe('user');
    expect(availableRolesFor({ is_queue_owner: false, is_operator: true })[0]).toBe('user');
    expect(
      availableRolesFor({ is_queue_owner: false, is_operator: false, is_admin: true })[0],
    ).toBe('user');
  });

  it('adds the role flags it holds, after user', () => {
    expect(
      availableRolesFor({ is_queue_owner: true, is_operator: true, is_reviewer: true }),
    ).toEqual(['user', 'owner', 'operator', 'reviewer']);
  });
});
