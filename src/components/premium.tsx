import { Pressable } from '@/components/ui/pressable';
import { lhref } from '@/lib/i18n/href';
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTranslation } from 'react-i18next';
import Svg, { Path, Rect } from 'react-native-svg';

import { AttndioLogo } from '@/components/attndio-logo';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Subscription / premium UI language.
 *
 * Everything a paid plan unlocks is marked with the amber `premium` accent and
 * the attnd.io mark (a lock once the feature is locked for the current account).
 * Tapping the mark — or a locked control — always explains itself on the
 * features info page.
 *
 * A premium control is `locked` when the signed-in account lacks the
 * entitlement: it stays visible but dimmed and inert, shows a tooltip on hover
 * (web) / long-press (native), and routes any press to the info page.
 */
type LockedProps = { locked?: boolean; onLockedPress?: () => void; onLockedHref?: string };

/** The premium info page for the current locale. Built per call, never a
 *  module constant — `lhref` reads the active locale when it runs. */
function featuresRoute(): string {
  return `${lhref('')}/features`;
}

/** Hover (web) / long-press (native) state that reveals a locked control's tooltip. */
function useLockHover(locked?: boolean) {
  const [hovered, setHovered] = useState(false);
  return {
    showTooltip: !!locked && hovered,
    hoverProps: locked
      ? {
          onHoverIn: () => setHovered(true),
          onHoverOut: () => setHovered(false),
          onLongPress: () => setHovered(true),
          onPressOut: () => setHovered(false),
        }
      : undefined,
  };
}

/** Small padlock glyph for the locked state (drawn locally to stay svg-only). */
function LockGlyph({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M8 10V7a4 4 0 0 1 8 0v3"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        fill="none"
      />
      <Rect x="5" y="10" width="14" height="10" rx="2" fill={color} />
    </Svg>
  );
}

/** Amber premium badge: the brand mark, or a lock once the feature is locked. */
export function PremiumMark({ locked, size = 18 }: LockedProps & { size?: number }) {
  const theme = useTheme();
  if (locked) return <LockGlyph size={Math.max(size - 3, 12)} color={theme.premium} />;
  return <AttndioLogo size={size} color={theme.premium} />;
}

function PremiumTooltip({ visible }: { visible: boolean }) {
  const { t } = useTranslation();
  const theme = useTheme();
  if (!visible) return null;
  return (
    <View style={[styles.tooltipWrap, { pointerEvents: 'none' }]}>
      <View
        style={[
          styles.tooltip,
          { backgroundColor: theme.backgroundSelected, borderColor: theme.premium },
        ]}
      >
        <ThemedText type="small" style={{ color: theme.premium }}>
          {t('premium.tooltip')}
        </ThemedText>
      </View>
    </View>
  );
}

/**
 * Amber-outlined button with the attnd.io mark.
 *
 * With `locked`, the button is not actionable: it dims, hints on hover/long-press
 * and any press opens the features page instead of running `onPress`.
 */
export function PremiumButton({
  title,
  onPress,
  href,
  onLockedPress,
  onLockedHref,
  fullWidth,
  disabled,
  loading,
  locked,
  style,
}: {
  title: string;
  onPress?: () => void;
  href?: string;
  fullWidth?: boolean;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
} & LockedProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const dim = disabled || loading;
  const { showTooltip, hoverProps } = useLockHover(locked);
  const lockedHref = onLockedHref ?? (!onLockedPress ? featuresRoute() : undefined);
  return (
    <View
      style={[
        styles.button,
        { borderColor: theme.premium, opacity: dim ? 0.5 : locked ? 0.6 : 1 },
        fullWidth && styles.full,
        style,
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('premium.tooltip')}
        href={lockedHref}
        onPress={onLockedPress}
        style={styles.mark}
        {...hoverProps}
      >
        <PremiumMark locked={locked} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        href={locked ? lockedHref : href}
        onPress={locked ? onLockedPress : onPress}
        disabled={dim && !locked}
        style={styles.body}
        {...hoverProps}
      >
        <Text style={[styles.label, { color: theme.premium }]}>{loading ? '…' : title}</Text>
      </Pressable>
      <PremiumTooltip visible={showTooltip} />
    </View>
  );
}

/**
 * A label about a subscriber feature, bordered in the premium accent. With
 * `locked` it dims and opens the features page when pressed.
 */
export function PremiumLabel({
  children,
  locked,
  onLockedPress,
  onLockedHref,
}: { children: ReactNode } & LockedProps) {
  const theme = useTheme();
  const { showTooltip, hoverProps } = useLockHover(locked);
  const chip = (
    <View style={[styles.chip, { borderColor: theme.premium, opacity: locked ? 0.6 : 1 }]}>
      <PremiumMark locked={locked} size={13} />
      <ThemedText type="small" style={{ color: theme.premium }}>
        {children}
      </ThemedText>
      <PremiumTooltip visible={showTooltip} />
    </View>
  );
  if (!locked) return chip;
  return (
    <Pressable
      href={onLockedHref ?? (!onLockedPress ? featuresRoute() : undefined)}
      onPress={onLockedPress}
      style={styles.chipPress}
      accessibilityRole="button"
      {...hoverProps}
    >
      {chip}
    </Pressable>
  );
}

/**
 * Wraps any premium control (e.g. a custom tab or menu item). When `locked`, the
 * control stays visible but dimmed and inert; hovering hints and pressing opens
 * the features page.
 */
export function PremiumLock({
  locked,
  onLockedPress,
  onLockedHref,
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
} & LockedProps) {
  const { showTooltip, hoverProps } = useLockHover(locked);
  if (!locked) return <>{children}</>;
  return (
    <View style={style}>
      <View style={[styles.lockedContent, { pointerEvents: 'none' }]}>{children}</View>
      <Pressable
        style={StyleSheet.absoluteFill}
        accessibilityRole="button"
        href={onLockedHref ?? (!onLockedPress ? featuresRoute() : undefined)}
        onPress={onLockedPress}
        {...hoverProps}
      />
      <PremiumTooltip visible={showTooltip} />
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'stretch',
    maxWidth: '100%',
    borderWidth: 1,
    borderRadius: 8,
  },
  full: { alignSelf: 'stretch' },
  mark: {
    justifyContent: 'center',
    paddingVertical: Spacing.two,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.one,
  },
  body: {
    // Keep the label's intrinsic width in wrapping action rows. `flex: 1`
    // gives it a zero basis on native, collapsing the action to just the mark.
    flexGrow: 1,
    flexShrink: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.two,
    paddingLeft: Spacing.one,
    paddingRight: Spacing.three,
  },
  label: { fontWeight: '600', fontSize: 15, flexShrink: 1 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: Spacing.half,
    paddingHorizontal: Spacing.two,
    alignSelf: 'flex-start',
  },
  chipPress: { alignSelf: 'flex-start' },
  lockedContent: { opacity: 0.6 },
  tooltipWrap: {
    position: 'absolute',
    top: -34,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 20,
  },
  tooltip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: Spacing.half,
    paddingHorizontal: Spacing.two,
    maxWidth: 280,
  },
});
