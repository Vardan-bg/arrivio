import { StyleSheet, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import type { ImageProps, ImageStyle } from 'expo-image';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { getCategoryOrDefault } from '@/lib/constants/categories';
import { normalizeStorageUrl } from '@/lib/storage-url';

/**
 * Cover size → how large the placeholder glyph reads. The art is vector
 * (`react-native-svg`), so one component serves every surface: a 40px admin
 * row, a 64px service thumbnail and a full-width event hero all use the same
 * SVG and only the mark is resized. No separate thumbnail files to generate —
 * a vector is already crisp at every size.
 */
/** Glyph size per cover size. Exported so the "small art for small boxes"
 *  contract is testable without reaching into the SVG tree. */
export const COVER_GLYPH_SIZE = { xs: 16, sm: 26, md: 42, lg: 64 } as const;
export type CoverSize = keyof typeof COVER_GLYPH_SIZE;

type EntityCoverProps = {
  /** Uploaded cover URL; the placeholder renders when absent. */
  uri?: string | null;
  /** Queue category value driving the tint + glyph. */
  category?: string | null;
  size?: CoverSize;
  /** Container box (width/height/borderRadius) — the cover fills it. */
  style?: StyleProp<ViewStyle>;
  contentFit?: ImageProps['contentFit'];
  contentPosition?: ImageProps['contentPosition'];
};

/**
 * Shared queue / event / attendance cover. Renders the real photo when the
 * entity has one, otherwise a generated SVG placeholder: the category tint
 * with a diagonal sheen and its category glyph. Decorative by design — every
 * caller names the entity in adjacent text, so it is hidden from screen
 * readers instead of repeating a label.
 */
export function EntityCover({
  uri,
  category,
  size = 'md',
  style,
  contentFit = 'cover',
  contentPosition,
}: EntityCoverProps) {
  const resolvedUri = normalizeStorageUrl(uri);
  if (resolvedUri) {
    return (
      <Image
        source={{ uri: resolvedUri }}
        style={style as StyleProp<ImageStyle>}
        contentFit={contentFit}
        contentPosition={contentPosition}
        accessible={false}
        testID="entity-cover-image"
      />
    );
  }

  const cat = getCategoryOrDefault(category);
  const Glyph = cat.icon;

  return (
    <View
      style={[styles.placeholder, { backgroundColor: cat.color }, style]}
      accessible={false}
      testID="entity-cover-placeholder"
    >
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        style={StyleSheet.absoluteFill}
      >
        <Defs>
          <LinearGradient id="entityCoverSheen" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#ffffff" stopOpacity="0.3" />
            <Stop offset="1" stopColor="#000000" stopOpacity="0.3" />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={100} height={100} fill="url(#entityCoverSheen)" />
      </Svg>
      <Glyph
        size={COVER_GLYPH_SIZE[size]}
        color="rgba(255,255,255,0.92)"
        strokeWidth={size === 'lg' ? 1.5 : 2}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  placeholder: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
