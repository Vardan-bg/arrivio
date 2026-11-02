import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SettingsHub } from '@/components/settings-hub';

/** Personal account hub behind the mobile "Account" tab. */
export default function AccountScreen() {
  const { t } = useTranslation();

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <Stack.Screen
        options={{ title: t('nav.account'), headerBackTitle: t('common.back') }}
      />
      <SettingsHub mode="user" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
});
