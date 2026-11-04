import { DecorativeImage } from '@/components/decorative-image';
import { ThemedText } from '@/components/themed-text';
import { flagUrl } from '@/lib/i18n/flags';

type LanguageFlagProps = {
  code: string;
  /** Emoji fallback from the language registry (used when no flag image exists). */
  flag?: string;
  size?: number;
  testID?: string;
};

/**
 * Small language flag used by every language picker/admin surface.
 *
 * Flags have different natural aspect ratios (GB is 2:1, most are 3:2), so the
 * image is letterboxed inside one 4:3 box instead of being stretched. A `w80`
 * source (4x the usual 20 px display) keeps it sharp on high-DPI screens and
 * satisfies Lighthouse's image-size-responsive check. The flag is decorative:
 * the language name next to it is the accessible label.
 */
export function LanguageFlag({ code, flag, size = 20, testID }: LanguageFlagProps) {
  const uri = flagUrl(code, size <= 24 ? 'w80' : 'w160');
  if (uri) {
    return (
      <DecorativeImage
        source={{ uri }}
        style={{ width: size, height: Math.round(size * 0.75) }}
        contentFit="contain"
        testID={testID}
      />
    );
  }
  if (flag) {
    return (
      <ThemedText accessible={false} style={{ fontSize: size }}>
        {flag}
      </ThemedText>
    );
  }
  return null;
}
