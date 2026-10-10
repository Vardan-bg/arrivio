import { lhref } from '@/lib/i18n/href';
'use client';

import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useAuth } from '@/contexts/auth';

export default function MonitorSignOutScreen() {
  const { t } = useTranslation();
  const { signOut } = useAuth();

  useEffect(() => {
    signOut(lhref('/sign-in'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <SafeAreaView style={styles.container}>
      <ThemedView style={styles.center}>
        <ThemedText>{t('common.loading')}</ThemedText>
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
});
