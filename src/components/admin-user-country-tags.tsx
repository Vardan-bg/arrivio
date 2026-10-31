import { View, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { Spacing } from '@/constants/theme';
export function AdminUserCountryTags({
  locationCountry,
  paymentCountry,
}: {
  locationCountry: string | null | undefined;
  paymentCountry: string | null | undefined;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <View style={styles.row}>
      <View style={[styles.tag, { borderColor: theme.border }]}>
        <ThemedText type="small">
          {t('adminPayments.locationTag', { code: locationCountry ?? '—' })}
        </ThemedText>
      </View>
      <View style={[styles.tag, { borderColor: theme.border }]}>
        <ThemedText type="small">
          {t('adminPayments.paymentTag', { code: paymentCountry ?? '—' })}
        </ThemedText>
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  tag: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
  },
});
