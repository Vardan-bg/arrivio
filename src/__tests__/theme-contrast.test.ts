import { Colors } from '@/constants/theme';

/**
 * Text tokens are used at 14 px on the shared surfaces below, so WCAG AA
 * requires 4.5:1. Keep this list to tokens that are actually used as *text*;
 * fill tokens (primary, danger, premium...) have their own on-fill pairs and
 * are intentionally not asserted here.
 */
const SURFACES = ['background', 'backgroundElement', 'backgroundSelected'] as const;
const TEXT_TOKENS = ['text', 'textSecondary', 'link', 'buttonText'] as const;

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

describe.each(['light', 'dark'] as const)('%s theme text contrast', (scheme) => {
  it.each(TEXT_TOKENS)('%s is at least 4.5:1 on every surface', (token) => {
    const theme = Colors[scheme];
    for (const surface of SURFACES) {
      expect({
        token,
        surface,
        ratio: Number(contrast(theme[token], theme[surface]).toFixed(2)),
      }).toMatchObject({ token, surface, ratio: expect.any(Number) });
      expect(contrast(theme[token], theme[surface])).toBeGreaterThanOrEqual(4.5);
    }
  });
});
