import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PremiumButton } from '@/components/premium';
import { ThemedText } from '@/components/themed-text';
import { Spacing, contentColumn } from '@/constants/theme';
import { lhref } from '@/lib/i18n/href';

/** Full-screen upsell used when a queue's owner plan does not include a feature. */
export function PremiumUpsell({ title, body }: { title: string; body: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <ThemedText type="title">{title}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {body}
        </ThemedText>
        <PremiumButton
          title={t('features.cta')}
          fullWidth
          onPress={() => router.push(lhref('/features/owner') as never)}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: Spacing.four, gap: Spacing.two, ...contentColumn() },
});
