import { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/button';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { ApiError } from '@/lib/api-client';
import { normalizeBillingCountry } from '@/lib/subscription-pricing';
import { COUNTRIES } from '@/lib/constants/countries';
import { updateAdminUserPaymentCountry } from '@/lib/api/admin';

export function AdminPaymentCountryEditor({
  userId,
  currentCountry,
  onSaved,
}: {
  userId: string;
  currentCountry: string | null;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [country, setCountry] = useState(currentCountry ?? '');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const code = normalizeBillingCountry(country);
  if (!editing)
    return (
      <Button
        title={t('adminPayments.editCountry')}
        variant="secondary"
        onPress={() => {
          setCountry(currentCountry ?? '');
          setReason('');
          setError(null);
          setEditing(true);
        }}
      />
    );
  return (
    <View style={{ gap: Spacing.two }}>
      <ThemedText type="smallBold">{t('adminPayments.editCountry')}</ThemedText>
      <ThemedText type="small">{t('adminPayments.editHint')}</ThemedText>
      <ThemedInput
        accessibilityLabel={t('adminPayments.countryCode')}
        placeholder={t('adminPayments.countryCode')}
        value={country}
        onChangeText={(v) => setCountry(v.toUpperCase())}
        maxLength={2}
        autoCapitalize="characters"
        autoCorrect={false}
        editable={!saving}
      />
      {code && (
        <ThemedText type="small">{COUNTRIES.find((c) => c.code === code)?.name ?? code}</ThemedText>
      )}
      <ThemedInput
        accessibilityLabel={t('adminPayments.correctionReason')}
        placeholder={t('adminPayments.correctionReason')}
        value={reason}
        onChangeText={setReason}
        maxLength={500}
        multiline
        editable={!saving}
      />
      {error && <ThemedText accessibilityRole="alert">{error}</ThemedText>}
      <Button
        title={t('adminPayments.saveCountry')}
        loading={saving}
        disabled={!code || code === currentCountry || !reason.trim() || saving}
        onPress={async () => {
          if (!code) return;
          setSaving(true);
          setError(null);
          try {
            await updateAdminUserPaymentCountry(userId, {
              countryCode: code,
              expectedCountryCode: currentCountry,
              reason: reason.trim(),
            });
            setEditing(false);
            onSaved();
          } catch (e) {
            const key = e instanceof ApiError ? e.code : null;
            setError(
              t(
                key === 'payment_in_progress'
                  ? 'adminPayments.editPending'
                  : key === 'payment_country_changed'
                    ? 'adminPayments.editStale'
                    : 'adminPayments.editFailed',
              ),
            );
          } finally {
            setSaving(false);
          }
        }}
      />
      <Button
        title={t('common.cancel')}
        variant="secondary"
        disabled={saving}
        onPress={() => setEditing(false)}
      />
    </View>
  );
}
