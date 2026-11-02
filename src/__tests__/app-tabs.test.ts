import {
  OWNER_TABS,
  USER_TABS,
  activeTabKey,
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
  it('returns the user scope only for the four user roots', () => {
    expect(tabScopeForPath('/en')).toBe('user');
    expect(tabScopeForPath('/en/my')).toBe('user');
    expect(tabScopeForPath('/en/user/watches')).toBe('user');
    expect(tabScopeForPath('/en/account')).toBe('user');
  });

  it('returns the owner scope only for the four owner roots', () => {
    expect(tabScopeForPath('/en/owner')).toBe('owner');
    expect(tabScopeForPath('/en/owner/queues')).toBe('owner');
    expect(tabScopeForPath('/en/owner/analytics')).toBe('owner');
    expect(tabScopeForPath('/en/owner/more')).toBe('owner');
  });

  it('hides the bar on detail and action screens', () => {
    expect(tabScopeForPath('/en/owner/queues/abc')).toBeNull();
    expect(tabScopeForPath('/en/account/security')).toBeNull();
    expect(tabScopeForPath('/en/user/clients')).toBeNull();
    expect(tabScopeForPath('/en/queues/abc/book')).toBeNull();
    expect(tabScopeForPath('/en/browse/food')).toBeNull();
  });
});

describe('activeTabKey', () => {
  it('marks the current user tab', () => {
    expect(activeTabKey('/en', USER_TABS)).toBe('explore');
    expect(activeTabKey('/es/my', USER_TABS)).toBe('places');
    expect(activeTabKey('/en/user/watches', USER_TABS)).toBe('alerts');
    expect(activeTabKey('/en/account', USER_TABS)).toBe('account');
    expect(activeTabKey('/en/user/clients', USER_TABS)).toBeNull();
  });

  it('marks the current owner tab', () => {
    expect(activeTabKey('/en/owner', OWNER_TABS)).toBe('overview');
    expect(activeTabKey('/en/owner/queues', OWNER_TABS)).toBe('queues');
    expect(activeTabKey('/en/owner/analytics', OWNER_TABS)).toBe('analytics');
    expect(activeTabKey('/en/owner/more', OWNER_TABS)).toBe('more');
    expect(activeTabKey('/en/owner/webhooks', OWNER_TABS)).toBeNull();
  });

  it('keeps user and owner destinations separate', () => {
    const userPaths = USER_TABS.map((tab) => tab.path);
    const ownerPaths = OWNER_TABS.map((tab) => tab.path);
    expect(new Set([...userPaths, ...ownerPaths]).size).toBe(userPaths.length + ownerPaths.length);
  });
});

describe('shouldShowBottomTabs', () => {
  it('is off on desktop web', () => {
    expect(shouldShowBottomTabs({ mobileTabs: false, pathname: '/en', hasUser: true })).toBe(false);
    expect(
      shouldShowBottomTabs({ mobileTabs: false, pathname: '/en/owner', hasUser: true }),
    ).toBe(false);
  });

  it('needs a signed-in user in the user area', () => {
    expect(shouldShowBottomTabs({ mobileTabs: true, pathname: '/en', hasUser: true })).toBe(true);
    expect(shouldShowBottomTabs({ mobileTabs: true, pathname: '/en', hasUser: false })).toBe(
      false,
    );
    expect(shouldShowBottomTabs({ mobileTabs: true, pathname: '/en/my', hasUser: true })).toBe(
      true,
    );
  });

  it('shows the owner set on owner roots and hides it on details', () => {
    expect(
      shouldShowBottomTabs({ mobileTabs: true, pathname: '/en/owner', hasUser: true }),
    ).toBe(true);
    expect(
      shouldShowBottomTabs({ mobileTabs: true, pathname: '/en/owner/queues', hasUser: true }),
    ).toBe(true);
    expect(
      shouldShowBottomTabs({ mobileTabs: true, pathname: '/en/owner/queues/abc', hasUser: true }),
    ).toBe(false);
    expect(
      shouldShowBottomTabs({ mobileTabs: true, pathname: '/en/account/security', hasUser: true }),
    ).toBe(false);
  });
});
