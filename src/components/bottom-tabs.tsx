import { usePathname } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Pressable } from '@/components/ui/pressable';
import { Spacing } from '@/constants/theme';
import { useTabBadges } from '@/hooks/use-tab-badges';
import { useTheme } from '@/hooks/use-theme';
import { activeTabKey, pathWithoutLocale, type AppTabItem } from '@/lib/app-tabs';
import { lhref } from '@/lib/i18n/href';
import { findLanguage } from '@/lib/i18n/languages';

type BottomTabsProps = {
  tabs: AppTabItem[];
  testID?: string;
};

/**
 * Bottom navigation for native and mobile web. Desktop web never renders it
 * (see `useMobileTabs`), so the existing top navigation stays in charge there.
 *
 * This is a sibling of the navigator rather than a route `Tabs` layout: the app
 * already has a public locale tree, gated groups and three separate role
 * stacks, and rebuilding them as tab navigators would churn every route.
 */
export function BottomTabs({ tabs, testID = 'bottom-tabs' }: BottomTabsProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const selectedKey = activeTabKey(pathname, tabs);
  const currentPath = pathWithoutLocale(pathname);
  const badges = useTabBadges({
    places: tabs.some((tab) => tab.key === 'places'),
    alerts: tabs.some((tab) => tab.key === 'alerts'),
  });
  // Prefer the locale in the current URL, not the (possibly not-yet-synced)
  // UI locale, so a tab press cannot switch the visitor back to English.
  const localeSegment = pathname.split('/')[1];
  const urlLocale = findLanguage(localeSegment)?.code;

  return (
    <View
      testID={testID}
      accessibilityRole="tablist"
      style={[
        styles.bar,
        {
          backgroundColor: theme.background,
          borderTopColor: theme.border,
          paddingBottom: Math.max(insets.bottom, Spacing.two),
        },
      ]}
    >
      <View style={styles.row}>
        {tabs.map((tab) => {
          const selected = tab.key === selectedKey;
          const Icon = tab.icon;
          return (
            <Pressable
              key={tab.key}
              testID={`${testID}-${tab.key}`}
              accessibilityRole="tab"
              accessibilityLabel={t(tab.labelKey)}
              accessibilityState={{ selected }}
              aria-selected={selected}
              href={lhref(tab.path, urlLocale)}
              replace
              onPress={(event) => {
                // A descendant keeps its tab highlighted, but pressing it must
                // still go to the tab root instead of doing nothing.
                const atRoot = tab.path === '/' ? currentPath === '/' : currentPath === tab.path;
                if (selected && atRoot) event?.preventDefault();
              }}
              style={styles.tab}
            >
              {({ pressed }) => (
                <>
                  {/* Only the icon gets the pill. A background on the tab Pressable
                      wrapped the icon and the label into one square on Android. */}
                  <View
                    style={[
                      styles.iconWrap,
                      (selected || pressed) && {
                        backgroundColor: selected
                          ? theme.backgroundSelected
                          : theme.buttonPressedBackground,
                      },
                    ]}
                  >
                    <Icon
                      size={20}
                      strokeWidth={selected ? 2.3 : 1.9}
                      color={selected ? theme.primary : theme.textSecondary}
                    />
                    {((tab.key === 'places' && badges.places) ||
                      (tab.key === 'alerts' && badges.alerts)) ? (
                      <View
                        testID={`${tab.key}-dot`}
                        accessible={false}
                        pointerEvents="none"
                        style={[
                          styles.dot,
                          { backgroundColor: theme.danger, borderColor: theme.background },
                        ]}
                      />
                    ) : null}
                  </View>
                  <ThemedText
                    numberOfLines={1}
                    themeColor={selected ? 'primary' : 'textSecondary'}
                    style={[styles.label, selected && styles.labelSelected]}
                  >
                    {t(tab.labelKey)}
                  </ThemedText>
                </>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.one,
  },
  row: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    flexDirection: 'row',
    paddingHorizontal: Spacing.one,
  },
  tab: {
    flex: 1,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderRadius: 12,
    paddingVertical: Spacing.half,
  },
  iconWrap: {
    width: 44,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    overflow: 'hidden',
  },
  dot: {
    position: 'absolute',
    top: 3,
    right: 9,
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 1.5,
  },
  label: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    width: '100%',
    textAlign: 'center',
  },
  labelSelected: {
    fontWeight: '700',
  },
});
