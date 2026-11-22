import {
  OWNER_TABS,
  USER_TABS,
  activeTabKey,
  isTabRoot,
  pathWithoutLocale,
  shouldShowBottomTabs,
  tabScopeForPath,
} from '@/lib/app-tabs';

describe('pathWithoutLocale', () => {
  it('strips a supported locale prefix', () => {
    expect(pathWithoutLocale('/en')).toBe('/');
    expect(pathWithoutLocale('/es/owner/queues')).toBe('/owner/queues');
    expect(pathWithoutLocale('/hy/user/watches')).toBe('/user/watches');
  });

  it('leaves a bare app path alone', () => {
    expect(pathWithoutLocale('/owner/queues')).toBe('/owner/queues');
    expect(pathWithoutLocale('/my')).toBe('/my');
    expect(pathWithoutLocale('/')).toBe('/');
  });
});

describe('tabScopeForPath', () => {
  it('keeps the user scope on every customer surface', () => {
    expect(tabScopeForPath('/en')).toBe('user');
    expect(tabScopeForPath('/en/my')).toBe('user');
    expect(tabScopeForPath('/en/user/watches')).toBe('user');
    expect(tabScopeForPath('/en/account')).toBe('user');
    expect(tabScopeForPath('/en/account/security')).toBe('user');
    expect(tabScopeForPath('/en/user/clients')).toBe('user');
    expect(tabScopeForPath('/en/queues/abc/book')).toBe('user');
    expect(tabScopeForPath('/en/browse/food')).toBe('user');
    expect(tabScopeForPath('/en/org/abc')).toBe('user');
  });

  it('keeps the owner scope on every owner surface except the Operations Room', () => {
    expect(tabScopeForPath('/en/owner')).toBe('owner');
    expect(tabScopeForPath('/en/owner/queues')).toBe('owner');
    expect(tabScopeForPath('/en/owner/queues/abc')).toBe('owner');
    expect(tabScopeForPath('/en/owner/webhooks')).toBe('owner');
    expect(tabScopeForPath('/en/owner/queues/abc/operations')).toBeNull();
  });

  it('hides the bar on focused workspaces, auth, owner forms and public marketing/legal pages', () => {
    expect(tabScopeForPath('/en/operator/queues/abc')).toBeNull();
    expect(tabScopeForPath('/en/monitor/abc')).toBeNull();
    expect(tabScopeForPath('/en/admin')).toBeNull();
    expect(tabScopeForPath('/en/sign-in')).toBeNull();
    expect(tabScopeForPath('/en/owner/sign-in')).toBeNull();
    expect(tabScopeForPath('/en/queues/abc/operator/sign-in')).toBeNull();
    expect(tabScopeForPath('/en/verify/queue/code')).toBeNull();
    expect(tabScopeForPath('/en/embed/event')).toBeNull();
    expect(tabScopeForPath('/en/device')).toBeNull();
    expect(tabScopeForPath('/en/payment/callback')).toBeNull();
    expect(tabScopeForPath('/en/queues/create')).toBeNull();
    expect(tabScopeForPath('/en/organizations/abc')).toBeNull();
    expect(tabScopeForPath('/en/invitations')).toBeNull();
    expect(tabScopeForPath('/en/pricing')).toBeNull();
    expect(tabScopeForPath('/en/legal/privacy')).toBeNull();
  });
});

describe('activeTabKey', () => {
  it('marks the closest user tab, including descendants', () => {
    expect(activeTabKey('/en', USER_TABS)).toBe('explore');
    expect(activeTabKey('/es/my', USER_TABS)).toBe('places');
    expect(activeTabKey('/es/my/clients', USER_TABS)).toBe('places');
    expect(activeTabKey('/en/user/watches', USER_TABS)).toBe('alerts');
    expect(activeTabKey('/en/account', USER_TABS)).toBe('account');
    expect(activeTabKey('/en/account/security', USER_TABS)).toBe('account');
    expect(activeTabKey('/en/browse/food', USER_TABS)).toBe('explore');
    expect(activeTabKey('/en/queues/abc/book', USER_TABS)).toBe('explore');
    expect(activeTabKey('/en/user/clients', USER_TABS)).toBeNull();
  });

  it('marks the closest owner tab, including descendants', () => {
    expect(activeTabKey('/en/owner', OWNER_TABS)).toBe('overview');
    expect(activeTabKey('/en/owner/queues', OWNER_TABS)).toBe('queues');
    expect(activeTabKey('/en/owner/queues/abc/launch', OWNER_TABS)).toBe('queues');
    expect(activeTabKey('/en/owner/analytics', OWNER_TABS)).toBe('analytics');
    expect(activeTabKey('/en/owner/more', OWNER_TABS)).toBe('more');
    expect(activeTabKey('/en/owner/webhooks', OWNER_TABS)).toBe('overview');
  });

  it('keeps user and owner destinations separate', () => {
    const userPaths = USER_TABS.map((tab) => tab.path);
    const ownerPaths = OWNER_TABS.map((tab) => tab.path);
    expect(new Set([...userPaths, ...ownerPaths]).size).toBe(userPaths.length + ownerPaths.length);
  });
});

describe('isTabRoot', () => {
  it('is true only on primary destinations', () => {
    expect(isTabRoot('/en')).toBe(true);
    expect(isTabRoot('/en/my')).toBe(true);
    expect(isTabRoot('/en/owner/queues')).toBe(true);
    expect(isTabRoot('/en/account/security')).toBe(false);
    expect(isTabRoot('/en/owner/queues/abc')).toBe(false);
  });
});

describe('shouldShowBottomTabs', () => {
  it('is off on desktop web', () => {
    expect(shouldShowBottomTabs({ mobileTabs: false, pathname: '/en', hasUser: true })).toBe(false);
    expect(
      shouldShowBottomTabs({ mobileTabs: false, pathname: '/en/owner', hasUser: true }),
    ).toBe(false);
  });

  it('needs a signed-in user in the customer area', () => {
    expect(shouldShowBottomTabs({ mobileTabs: true, pathname: '/en', hasUser: true })).toBe(true);
    expect(shouldShowBottomTabs({ mobileTabs: true, pathname: '/en', hasUser: false })).toBe(
      false,
    );
    expect(shouldShowBottomTabs({ mobileTabs: true, pathname: '/en/account/security', hasUser: true })).toBe(
      true,
    );
    expect(shouldShowBottomTabs({ mobileTabs: true, pathname: '/en/queues/abc', hasUser: false })).toBe(
      false,
    );
  });

  it('shows the owner set on every owner surface except the Operations Room', () => {
    expect(
      shouldShowBottomTabs({ mobileTabs: true, pathname: '/en/owner', hasUser: true }),
    ).toBe(true);
    expect(
      shouldShowBottomTabs({ mobileTabs: true, pathname: '/en/owner/queues/abc', hasUser: true }),
    ).toBe(true);
    expect(
      shouldShowBottomTabs({
        mobileTabs: true,
        pathname: '/en/owner/queues/abc/operations',
        hasUser: true,
      }),
    ).toBe(false);
  });

  it('hides the bar on focused workspaces', () => {
    expect(
      shouldShowBottomTabs({ mobileTabs: true, pathname: '/en/operator/queues/abc', hasUser: true }),
    ).toBe(false);
    expect(
      shouldShowBottomTabs({ mobileTabs: true, pathname: '/en/monitor/abc', hasUser: true }),
    ).toBe(false);
  });
});
