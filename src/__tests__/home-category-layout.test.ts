import { resolveHomeCategoryLayout } from '@/lib/home-category-layout';

const base = { isWeb: true, desktopWeb: true, showAll: false };

describe('resolveHomeCategoryLayout', () => {
  it('keeps the compact row plus toggle on native', () => {
    expect(resolveHomeCategoryLayout({ ...base, isWeb: false, desktopWeb: false })).toEqual({
      expanded: false,
      showToggle: true,
    });
  });

  it('expands native categories when the toggle is open', () => {
    expect(
      resolveHomeCategoryLayout({ ...base, isWeb: false, desktopWeb: false, showAll: true }),
    ).toEqual({ expanded: true, showToggle: true });
  });

  it('starts desktop web with the compact row and toggle', () => {
    expect(resolveHomeCategoryLayout(base)).toEqual({ expanded: false, showToggle: true });
    expect(resolveHomeCategoryLayout({ ...base, showAll: true })).toEqual({
      expanded: true,
      showToggle: true,
    });
  });

  it('gives tablet- and phone-sized web views the same one-row toggle', () => {
    expect(resolveHomeCategoryLayout({ ...base, desktopWeb: false })).toEqual({
      expanded: false,
      showToggle: true,
    });
    expect(resolveHomeCategoryLayout({ ...base, desktopWeb: false, showAll: true })).toEqual({
      expanded: true,
      showToggle: true,
    });
  });
});
