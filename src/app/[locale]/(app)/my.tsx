import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MyPlacesList } from '@/components/my-places';

/**
 * "My places" as a real route for the mobile bottom tabs. Desktop web keeps the
 * in-content Browse | My places switch on the home screen.
 */
export default function MyPlacesScreen() {
  const { t } = useTranslation();
  const { locale = 'en' } = useLocalSearchParams<{ locale: string }>();

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <Stack.Screen
        options={{ title: t('places.title'), headerBackTitle: t('common.back') }}
      />
      <MyPlacesList locale={locale} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
});
