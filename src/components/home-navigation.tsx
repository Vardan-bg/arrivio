import { Compass, Bookmark, Bell, type LucideIcon } from '@/components/icons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Pressable } from '@/components/ui/pressable';
import { contentColumn, MaxWideWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { lhref } from '@/lib/i18n/href';

export type HomeTab = 'browse' | 'my';

type HomeNavigationProps = {
  value: HomeTab;
  onChange: (value: HomeTab) => void;
  locale?: string;
};

function NavTab({
  icon: Icon,
  label,
  selected = false,
  href,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  selected?: boolean;
  href?: string;
  onPress?: () => void;
}) {
  const theme = useTheme();
  const [hovered, setHovered] = useState(false);
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      aria-selected={selected}
      href={href}
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => [
        styles.tab,
        (hovered || pressed) && {
          backgroundColor: pressed ? theme.buttonPressedBackground : theme.backgroundElement,
        },
      ]}
    >
      {/* Brand color marks the current home section; this is page navigation. */}
      <View style={styles.icon}>
        <Icon
          size={18}
          strokeWidth={selected ? 2.2 : 1.8}
          color={selected ? theme.brand : theme.textSecondary}
          {...(Platform.OS === 'web'
            ? { 'aria-hidden': true as const }
            : { accessible: false })}
        />
      </View>
      <ThemedText
        numberOfLines={1}
        style={[styles.label, { fontWeight: selected ? '700' : '500' }]}
        themeColor={selected ? 'text' : 'textSecondary'}
      >
        {label}
      </ThemedText>
      {selected && (
        <View
          pointerEvents="none"
          style={[styles.indicator, { backgroundColor: theme.brand }]}
        />
      )}
    </Pressable>
  );
}

export function HomeNavigation({ value, onChange, locale }: HomeNavigationProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const options = [
    { value: 'browse' as const, label: t('home.browse'), icon: Compass },
    { value: 'my' as const, label: t('places.title'), icon: Bookmark },
  ];

  return (
    <View style={styles.container}>
      <View
        accessible={false}
        accessibilityRole="tablist"
        style={[styles.row, { borderColor: theme.border }]}
      >
        {options.map(({ value: tab, label, icon }) => {
          const selected = tab === value;
          return (
            <NavTab
              key={tab}
              icon={icon}
              label={label}
              selected={selected}
              onPress={() => {
                if (!selected) onChange(tab);
              }}
            />
          );
        })}
        <NavTab icon={Bell} label={t('nav.alerts')} href={lhref('/user/watches', locale)} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...contentColumn(MaxWideWidth),
    paddingHorizontal: Spacing.four,
    marginTop: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.four,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tab: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 1,
    minWidth: 0,
    minHeight: 56,
    gap: Spacing.two,
    paddingHorizontal: Spacing.one,
    paddingVertical: Spacing.three,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
  icon: { flexShrink: 0 },
  label: { fontSize: 15, lineHeight: 22, flexShrink: 1 },
  indicator: {
    position: 'absolute',
    bottom: -StyleSheet.hairlineWidth,
    left: 0,
    right: 0,
    height: 3,
    borderRadius: 3,
  },
});
