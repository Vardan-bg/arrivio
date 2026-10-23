import { lhref } from '@/lib/i18n/href';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { AttndioLogo } from '@/components/attndio-logo';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import {
  getSubscriptionPromotions,
  type SubscriptionKind,
  type SubscriptionPromotion,
} from '@/lib/api/account';
import { promoCopy, visiblePromotion } from '@/lib/subscription-promo';

/**
 * The delayed welcome gift, shown to a signed-in account on the dashboard of
 * the product area it applies to (user area → consumer, owner area → owner).
 * Pending copy sets the expectation ("open the app in N days"); active copy
 * states the remaining days and that the gift is one-time, never recurring.
 */
export function SubscriptionPromoBanner({
  kind,
  style,
}: {
  kind: SubscriptionKind;
  style?: StyleProp<ViewStyle>;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { user } = useAuth();
  const [promo, setPromo] = useState<SubscriptionPromotion | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!user) {
        setPromo(null);
        return;
      }
      let active = true;
      getSubscriptionPromotions()
        .then((rows) => {
          if (active) setPromo(visiblePromotion(rows, kind));
        })
        .catch(() => {
          if (active) setPromo(null);
        });
      return () => {
        active = false;
      };
    }, [user, kind]),
  );

  if (!user || !promo) return null;
  const copy = promoCopy(promo, t);
  if (!copy) return null;

  return (
    <View
      testID="subscription-promo-banner"
      style={[
        styles.card,
        { borderColor: theme.premium, backgroundColor: theme.backgroundElement },
        style,
      ]}
    >
      <View style={styles.head}>
        <AttndioLogo size={20} color={theme.premium} />
        <ThemedText type="smallBold" style={{ color: theme.premium, flexShrink: 1 }}>
          {copy.title}
        </ThemedText>
      </View>
      <ThemedText type="small">{copy.body}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {copy.footnote}
      </ThemedText>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={t('promo.viewSubscription')}
        onPress={() =>
          router.push(`${lhref('')}/account/subscription?kind=${kind}` as never)
        }
        style={styles.link}
      >
        <ThemedText type="smallBold" style={{ color: theme.premium }}>
          {t('promo.viewSubscription')}
        </ThemedText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  link: { alignSelf: 'flex-start', paddingTop: Spacing.half },
});
