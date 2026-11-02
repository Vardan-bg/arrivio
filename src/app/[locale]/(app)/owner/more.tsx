import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SettingsHub } from '@/components/settings-hub';

/** Business hub behind the owner "More" tab. */
export default function OwnerMoreScreen() {
  const { t } = useTranslation();

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <Stack.Screen options={{ title: t('nav.more'), headerBackTitle: t('common.back') }} />
      <SettingsHub mode="owner" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
});
