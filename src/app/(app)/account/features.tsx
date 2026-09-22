import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router } from 'expo-router';

import { ArrivioLogo } from '@/components/arrivio-logo';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const CONSUMER_KEYS = ['forecast', 'reminders', 'freedSlots', 'autoApply', 'accountWide'] as const;
const OWNER_KEYS = ['unlimitedQueues', 'analytics', 'rates', 'team', 'priority'] as const;

/**
 * What each subscription includes, for both products: Personal (consumer) and
 * Business (owner). Reached from the Arrivio mark on any premium button/label
 * and from the subscription page, so the badge is always self-explaining.
 */
export default function FeaturesScreen() {
  const { t } = useTranslation();
  const theme = useTheme();

  const renderGroup = (
    kind: 'consumer' | 'owner',
    keys: readonly string[],
  ) => (
    <ThemedView style={[styles.card, { borderColor: theme.premium }]}>
      <View style={styles.cardHeader}>
        <ArrivioLogo size={20} color={theme.premium} />
        <ThemedText type="subtitle" style={{ color: theme.premium }}>
          {t(`features.${kind}.title`)}
        </ThemedText>
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {t(`features.${kind}.intro`)}
      </ThemedText>
      {keys.map((key) => (
        <View key={key} style={styles.item}>
          <ThemedText type="smallBold">{t(`features.${kind}.${key}.title`)}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t(`features.${kind}.${key}.desc`)}
          </ThemedText>
        </View>
      ))}
    </ThemedView>
  );

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: t('features.title') }} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.hero}>
          <ArrivioLogo size={72} gradient />
          <ThemedText type="title">{t('features.title')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
            {t('features.subtitle')}
          </ThemedText>
        </View>

        {renderGroup('consumer', CONSUMER_KEYS)}
        {renderGroup('owner', OWNER_KEYS)}

        <Button
          title={t('features.cta')}
          onPress={() => router.push('/(app)/account/subscription' as any)}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: Spacing.four, gap: Spacing.three, width: '100%', maxWidth: 720, alignSelf: 'center' },
  hero: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.three },
  center: { textAlign: 'center' },
  card: { borderWidth: 1, borderRadius: Spacing.three, padding: Spacing.three, gap: Spacing.two },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  item: { gap: Spacing.half },
});
