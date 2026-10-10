import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';

import { WatchesList } from '@/components/watches-list';

export default function MyWatchesScreen() {
  const { t } = useTranslation();
  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: t('freedSlots.myWatches'), headerBackTitle: t('common.back') }} />
      <WatchesList />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
});
