import { useEffect, useMemo, type ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { AttendancePageRenderer } from '@/components/attendance-page-renderer';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { ensureLocaleResources } from '@/lib/i18n/runtime';

/** Preview language is local: never change the app's language, URL or preference. */
export function AttendancePagePreview(
  props: Omit<ComponentProps<typeof AttendancePageRenderer>, 'rsvpSlot'>,
) {
  const { i18n } = useTranslation();
  const previewI18n = useMemo(
    () =>
      i18n.cloneInstance({
        lng: props.locale,
        initAsync: false,
        // Share published resources and update when a runtime locale arrives.
        react: { ...i18n.options.react, bindI18nStore: 'added removed' },
      }),
    [i18n, props.locale],
  );
  useEffect(() => {
    void ensureLocaleResources(props.locale).catch(() => undefined);
  }, [props.locale]);
  return (
    <I18nextProvider i18n={previewI18n}>
      <AttendancePageRenderer {...props} rsvpSlot={<RegistrationPreview />} />
    </I18nextProvider>
  );
}

function RegistrationPreview() {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <View style={[styles.panel, { borderColor: theme.border }]}>
      <ThemedText style={styles.heading}>{t('attendance.rsvpTitle')}</ThemedText>
      <ThemedText type="small">{t('attendancePage.registrationHint')}</ThemedText>
      <Button title={t('attendance.rsvpButton')} disabled />
    </View>
  );
}
const styles = StyleSheet.create({
  panel: { gap: 8, padding: 12, borderWidth: 1, borderRadius: 12 },
  heading: { fontSize: 20, lineHeight: 28, fontWeight: '700' },
});
