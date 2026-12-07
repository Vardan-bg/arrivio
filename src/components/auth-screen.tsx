import { Pressable } from '@/components/ui/pressable';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AttndioLogo } from '@/components/attndio-logo';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useHydrated } from '@/hooks/use-hydrated';
import { useTheme } from '@/hooks/use-theme';

/**
 * Shared chrome for every auth screen (customer, owner, operator, monitor,
 * password recovery). Scrolling and keyboard handling are baked in so short
 * screens never clip the CTA, and a wide web window pairs the compact form card
 * with a brand/aside column instead of one narrow centered box.
 */
export function AuthScreen({
  title,
  subtitle,
  back,
  tabs,
  children,
  footer,
  compact = false,
}: {
  title: string;
  subtitle?: string | null;
  /** Show the back link inside the card (secondary/role screens). */
  back?: boolean;
  /** Role/mode tabs rendered above the title. */
  tabs?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** Single centered column only (monitor kiosk). */
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const hydrated = useHydrated();
  const { width } = useWindowDimensions();
  // The static export has no viewport; keep the first client render identical
  // and only add the wide aside after hydration. Branching on width during
  // hydration produced React #418 on every auth screen at desktop widths.
  const wide = hydrated && !compact && Platform.OS === 'web' && width >= 900;

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.layout, wide && styles.layoutWide]}>
            {wide ? (
              <View style={styles.aside}>
                <AttndioLogo size={44} gradient />
                <View style={styles.asideText}>
                  <ThemedText type="subtitle">{t('auth.asideTitle')}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('auth.asideBody')}
                  </ThemedText>
                </View>
                <View style={styles.points}>
                  {[t('auth.asidePoint1'), t('auth.asidePoint2'), t('auth.asidePoint3')].map(
                    (point) => (
                      <View key={point} style={styles.point}>
                        <View style={[styles.dot, { backgroundColor: theme.primary }]} />
                        <ThemedText type="small" style={styles.pointText}>
                          {point}
                        </ThemedText>
                      </View>
                    ),
                  )}
                </View>
              </View>
            ) : null}

            <View style={styles.column}>
              <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                {tabs ? <View style={styles.tabsWrap}>{tabs}</View> : null}
                {back ? (
                  <View style={styles.back}>
                    <AuthLink label={t('common.back')} onPress={() => router.back()} />
                  </View>
                ) : null}
                <View style={styles.header}>
                  <ThemedText type="subtitle">{title}</ThemedText>
                  {subtitle ? (
                    <ThemedText type="small" themeColor="textSecondary">
                      {subtitle}
                    </ThemedText>
                  ) : null}
                </View>
                <View style={styles.body}>{children}</View>
              </ThemedView>
              {footer ? <View style={styles.footer}>{footer}</View> : null}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Equal-width segmented tabs for the auth card (Personal / Business). */
export function AuthTabs({
  tabs,
}: {
  tabs: (AuthAction & { active: boolean })[];
}) {
  const theme = useTheme();
  return (
    <View style={[styles.tabs, { borderColor: theme.border }]}>
      {tabs.map((tab) => (
        <Pressable
          key={tab.label}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab.active }}
          href={tab.href}
          replace={tab.replace}
          onPress={tab.onPress}
          style={[
            styles.tab,
            tab.active && { backgroundColor: theme.backgroundSelected },
          ]}
        >
          <ThemedText type="small" style={tab.active ? styles.tabActive : undefined}>
            {tab.label}
          </ThemedText>
        </Pressable>
      ))}
    </View>
  );
}

export type AuthAction = { label: string; href?: string; replace?: boolean; onPress?: () => void };

/** One compact line of text actions ("Forgot password? · Create account"). */
export function AuthLinks({ items }: { items: AuthAction[] }) {
  return (
    <View style={styles.linksRow}>
      {items.map((item, index) => (
        <View key={item.label} style={styles.linkItem}>
          {index > 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              ·
            </ThemedText>
          ) : null}
          <AuthLink {...item} />
        </View>
      ))}
    </View>
  );
}

/** Question + action ("Personal account? Personal sign-in"). */
export function AuthSwitch({
  question,
  action,
}: {
  question: string;
  action: AuthAction;
}) {
  return (
    <View style={styles.switchRow}>
      <ThemedText type="small" themeColor="textSecondary">
        {question}
      </ThemedText>
      <AuthLink {...action} />
    </View>
  );
}

/**
 * The single text-action control used on auth screens: same size, color and
 * weight for every secondary action, so "forgot password", "create account"
 * and the role switch never drift apart.
 */
export function AuthLink({ label, href, replace, onPress }: AuthAction) {
  const theme = useTheme();
  return (
    <Pressable
      href={href}
      replace={replace}
      onPress={onPress}
      accessibilityRole={href ? 'link' : 'button'}
      hitSlop={6}
    >
      <ThemedText type="small" style={[styles.link, { color: theme.primary }]}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.four,
    // Clears the floating support bubble on phones.
    paddingBottom: Spacing.six,
  },
  layout: { width: '100%', maxWidth: 480, alignSelf: 'center', gap: Spacing.four },
  layoutWide: {
    maxWidth: 980,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.six,
  },
  aside: { flex: 1, maxWidth: 400, gap: Spacing.two },
  asideText: { gap: Spacing.one },
  points: { gap: Spacing.one, marginTop: Spacing.one },
  point: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 7 },
  pointText: { flex: 1 },
  column: { width: '100%', maxWidth: 480, gap: Spacing.three },
  card: {
    width: '100%',
    padding: Spacing.four,
    gap: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
  },
  back: { alignSelf: 'flex-start' },
  tabsWrap: { marginBottom: Spacing.one },
  tabs: { flexDirection: 'row', borderWidth: 1, borderRadius: 10, padding: 2, gap: 2 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 6, borderRadius: 8 },
  tabActive: { fontWeight: '700' },
  header: { gap: Spacing.one },
  body: { gap: Spacing.two },
  footer: { alignItems: 'center' },
  linksRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    columnGap: Spacing.two,
    rowGap: Spacing.one,
    marginTop: Spacing.one,
  },
  linkItem: { flexDirection: 'row', alignItems: 'center', columnGap: Spacing.one },
  switchRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    columnGap: Spacing.one,
    rowGap: Spacing.one,
  },
  link: { fontWeight: '600', lineHeight: 20 },
});
