import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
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
import { useTheme } from '@/hooks/use-theme';

/**
 * Shared chrome for every auth screen (customer, owner, operator, monitor,
 * password recovery). Fixes the two issues the old per-screen layout had:
 *
 * - the page scrolls and avoids the keyboard, so short screens and long forms
 *   never clip the CTA or the legal footer;
 * - on a wide web window the form card is paired with a brand/aside column, so
 *   the viewport is used instead of one narrow centered box.
 */
export function AuthScreen({
  title,
  subtitle,
  back,
  children,
  footer,
  compact = false,
}: {
  title: string;
  subtitle?: string | null;
  /** Show the back link inside the card (secondary/role screens). */
  back?: boolean;
  children: ReactNode;
  footer?: ReactNode;
  /** Single centered column only (monitor kiosk). */
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const wide = !compact && Platform.OS === 'web' && width >= 900;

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
                <AttndioLogo size={56} gradient />
                <View style={styles.asideText}>
                  <ThemedText type="title">{t('auth.asideTitle')}</ThemedText>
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

            <ThemedView style={[styles.card, { borderColor: theme.border }]}>
              {back ? (
                <Pressable
                  onPress={() => router.back()}
                  accessibilityRole="button"
                  hitSlop={8}
                  style={styles.back}
                >
                  <ThemedText type="link">{t('common.back')}</ThemedText>
                </Pressable>
              ) : null}
              <View style={styles.header}>
                <ThemedText type="title">{title}</ThemedText>
                {subtitle ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {subtitle}
                  </ThemedText>
                ) : null}
              </View>
              <View style={styles.body}>{children}</View>
              {footer ? <View style={styles.footer}>{footer}</View> : null}
            </ThemedView>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.five,
    // Clears the floating support bubble on phones.
    paddingBottom: Spacing.six,
  },
  layout: { width: '100%', maxWidth: 460, alignSelf: 'center', gap: Spacing.four },
  layoutWide: {
    maxWidth: 1040,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  aside: { flex: 1, maxWidth: 420, gap: Spacing.three },
  asideText: { gap: Spacing.two },
  points: { gap: Spacing.two, marginTop: Spacing.one },
  point: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 7 },
  pointText: { flex: 1 },
  card: {
    width: '100%',
    maxWidth: 460,
    padding: Spacing.four,
    gap: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
  },
  back: { alignSelf: 'flex-start' },
  header: { gap: Spacing.one },
  body: { gap: Spacing.three },
  footer: { gap: Spacing.two, alignItems: 'center' },
});
