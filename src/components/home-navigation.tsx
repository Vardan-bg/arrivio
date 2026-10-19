import { Compass, Bookmark } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Pressable } from '@/components/ui/pressable';
import { contentColumn, MaxWideWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type HomeTab = 'browse' | 'my';

type HomeNavigationProps = {
  value: HomeTab;
  onChange: (value: HomeTab) => void;
};

export function HomeNavigation({ value, onChange }: HomeNavigationProps) {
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
        {options.map(({ value: tab, label, icon: Icon }) => {
          const selected = tab === value;
          return (
            <Pressable
              key={tab}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              aria-selected={selected}
              onPress={() => {
                if (!selected) onChange(tab);
              }}
              style={({ pressed }) => [
                styles.tab,
                { backgroundColor: pressed ? theme.buttonPressedBackground : 'transparent' },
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
        })}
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
