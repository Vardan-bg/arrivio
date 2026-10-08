import { useTranslation } from 'react-i18next';
import { Linking, Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import type { GeoAddress } from '@/lib/geocode';

type Props = {
  onLocationSelect: (lat: number, lng: number, address: GeoAddress) => void;
  latitude?: number | null;
  longitude?: number | null;
};

export function LocationPicker(_props: Props) {
  void ({} as GeoAddress);
  const { t } = useTranslation();

  function handlePickOnMap() {
    Linking.openURL('https://www.openstreetmap.org/#map=5/0/0');
  }

  return (
    <ThemedView style={{ gap: Spacing.two, backgroundColor: 'transparent' }}>
      <Pressable style={styles.btnOutline} onPress={handlePickOnMap}>
        <ThemedText>{t('locationPicker.pickOnMap')}</ThemedText>
      </Pressable>
      <ThemedText type="small">{t('locationPicker.hint')}</ThemedText>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  btnOutline: {
    padding: Spacing.two,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.45)',
    alignItems: 'center',
  },
});
