import { MaxContentWidth, MaxWideWidth, contentColumn } from '@/constants/theme';

describe('contentColumn', () => {
  it('caps at MaxContentWidth and centers by default', () => {
    expect(contentColumn()).toEqual({ width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' });
  });

  it('accepts a wider column for discovery grids', () => {
    expect(contentColumn(MaxWideWidth)).toEqual({
      width: '100%',
      maxWidth: MaxWideWidth,
      alignSelf: 'center',
    });
  });

  it('defines wide wider than the default app column', () => {
    expect(MaxWideWidth).toBeGreaterThan(MaxContentWidth);
  });
});
