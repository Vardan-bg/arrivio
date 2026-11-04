import { createElement, type ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Svg, { Path } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ANDROID_STORE_URL, IOS_STORE_URL } from '@/lib/constants/store-links';

// Google Play mark (four-color triangle) and the Apple logo, 24x24 viewBox.
const PLAY_PATHS = [
  { d: 'M3.6 2.2C3.5 2.4 3.4 2.7 3.4 3v18c0 .3.1.6.2.8L13.7 12 3.6 2.2z', fill: '#00C3FF' },
  { d: 'M18.4 8.6 6.1 1.6c-.4-.2-.9-.2-1.2.1L14.8 12l3.6-3.4z', fill: '#FFD400' },
  { d: 'M4.9 22.3c.3.2.8.2 1.2 0l12.3-7-3.6-3.4L4.9 22.3z', fill: '#FF3A44' },
  { d: 'M18.4 15.4l2.5-1.4c.9-.5.9-1.5 0-2l-2.5-1.4-3.6 3.4 3.6 3.4z', fill: '#00E676' },
];
const APPLE_PATH =
  'M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701';

/**
 * App store links. `compact` is the two-icon row for the main-page top bar;
 * `footer` is the labeled, centered row above the legal links on public pages.
 * Store links only make sense in a browser — inside the app they would point at
 * the app the user already has — so both variants render on web only.
 */
export function StoreBadges({ variant = 'footer' }: { variant?: 'compact' | 'footer' }) {
  const { t } = useTranslation();
  const theme = useTheme();

  if (Platform.OS !== 'web') return null;

  const withLabel = (icon: ReactNode, label: string) =>
    variant === 'footer' ? (
      <View
        style={[
          styles.pill,
          { borderColor: theme.buttonBorder, backgroundColor: theme.backgroundElement },
        ]}
      >
        {icon}
        <ThemedText type="smallBold">{label}</ThemedText>
      </View>
    ) : (
      <View style={styles.compactHit}>{icon}</View>
    );

  return (
    <View style={variant === 'footer' ? styles.footer : styles.compactRoot}>
      {variant === 'footer' ? (
        <ThemedText type="small" themeColor="textSecondary" style={styles.caption}>
          {t('store.getApp')}
        </ThemedText>
      ) : null}
      <View style={variant === 'footer' ? styles.footerRow : styles.compactRow}>
        {anchor(
          ANDROID_STORE_URL,
          t('store.getOnAndroid'),
          'store-android',
          withLabel(<PlayMark size={variant === 'footer' ? 20 : 18} />, t('store.googlePlay')),
          variant,
        )}
        {anchor(
          IOS_STORE_URL,
          t('store.getOnIos'),
          'store-ios',
          withLabel(
            <AppleMark size={variant === 'footer' ? 22 : 18} color={theme.text} />,
            t('store.appStore'),
          ),
          variant,
        )}
      </View>
    </View>
  );
}

function anchor(
  href: string,
  label: string,
  testID: string,
  children: ReactNode,
  variant: 'compact' | 'footer',
) {
  return createElement(
    'a',
    {
      key: testID,
      href,
      target: '_blank',
      rel: 'noopener noreferrer',
      'aria-label': label,
      'data-testid': testID,
      style: {
        textDecoration: 'none',
        color: 'inherit',
        display: variant === 'footer' ? 'block' : 'flex',
        alignItems: 'center',
      },
    },
    children,
  );
}

function PlayMark({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      {PLAY_PATHS.map((path) => (
        <Path key={path.fill} d={path.d} fill={path.fill} />
      ))}
    </Svg>
  );
}

function AppleMark({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <Path d={APPLE_PATH} fill={color} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  footer: { alignItems: 'center', gap: Spacing.one },
  caption: { textAlign: 'center' },
  footerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    height: 40,
    minWidth: 132,
    paddingHorizontal: Spacing.three,
    borderRadius: 10,
    borderWidth: 1,
  },
  compactRoot: { flexDirection: 'row', alignItems: 'center' },
  compactRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  compactHit: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 5,
    borderRadius: 8,
  },
});
