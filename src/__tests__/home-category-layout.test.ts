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

  it('shows the wrapped grid without a toggle on desktop web', () => {
    expect(resolveHomeCategoryLayout(base)).toEqual({ expanded: true, showToggle: false });
  });

  it('gives tablet- and phone-sized web views the app toggle', () => {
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
