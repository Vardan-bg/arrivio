import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { NoIndexHead } from '@/components/no-index-head';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { getQueueIdByPublicCode } from '@/lib/api/queues';
import { lhref } from '@/lib/i18n/href';

/**
 * G9 short-link alias: `/<locale>/q/<public_code>` → the canonical
 * `/<locale>/queues/<uuid>` page. Deliberately noindex (an alias must not
 * compete with the queue's canonical page) and client-resolved, so the static
 * export keeps only the UUID pages.
 */
export default function QueueShortLinkScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { code, locale } = useLocalSearchParams<{ code: string; locale: string }>();
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let active = true;
    if (!code) return;
    getQueueIdByPublicCode(code)
      .then((id) => {
        if (!active) return;
        if (id) router.replace(lhref(`/queues/${id}`, locale) as never);
        else setMissing(true);
      })
      .catch(() => {
        if (active) setMissing(true);
      });
    return () => {
      active = false;
    };
  }, [code, locale, router]);

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <NoIndexHead />
      <ThemedView style={styles.center}>
        <ThemedText>{!code || missing ? t('common.notFound') : t('common.loading')}</ThemedText>
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.four,
  },
});
