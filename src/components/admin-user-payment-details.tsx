import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { AdminPaymentCountryEditor } from '@/components/admin-payment-country-editor';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  getAdminUserPayments,
  type AdminPaymentRow,
  type AdminUserPayments,
} from '@/lib/api/admin';
import { COUNTRIES } from '@/lib/constants/countries';

const PAGE_SIZE = 10;
function paymentStage(row: AdminPaymentRow) {
  if (row.released_at) return 'released';
  if (row.refund_requested_at) return 'refundPending';
  if (row.cancel_requested_at) return 'releasePending';
  if (row.confirmed_at) return 'collected';
  if (row.capture_requested_at) return 'collectionPending';
  return row.status;
}

export function AdminUserPaymentDetails({
  userId,
  onCountryUpdated,
}: {
  userId: string;
  onCountryUpdated?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{
    userId: string;
    offset: number;
    data: AdminUserPayments;
  } | null>(null);
  const [errorUser, setErrorUser] = useState<string | null>(null);
  const data = loaded?.userId === userId && loaded.offset === offset ? loaded.data : null;
  useEffect(() => {
    if (!expanded) return;
    let cancelled = false;
    getAdminUserPayments(userId, offset, PAGE_SIZE)
      .then((result) => {
        if (!cancelled) setLoaded({ userId, offset, data: result });
      })
      .catch(() => {
        if (!cancelled) setErrorUser(userId);
      });
    return () => {
      cancelled = true;
    };
  }, [expanded, userId, offset, attempt]);
  const country = (code: string | null | undefined) =>
    code
      ? `${COUNTRIES.find((c) => c.code === code)?.name ?? code} (${code})`
      : t('adminPayments.notAvailable');
  const date = (value: string | null | undefined) =>
    value && Number.isFinite(new Date(value).getTime())
      ? new Intl.DateTimeFormat(i18n.resolvedLanguage ?? 'en', {
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(new Date(value))
      : t('adminPayments.notAvailable');
  const refresh = () => {
    setLoaded(null);
    setErrorUser(null);
    setAttempt((n) => n + 1);
  };
  return (
    <View style={styles.panel}>
      <Button
        title={t(expanded ? 'adminPayments.hide' : 'adminPayments.open')}
        variant="secondary"
        onPress={() => {
          setLoaded(null);
          setErrorUser(null);
          setExpanded((v) => !v);
        }}
      />
      {expanded && (
        <View style={[styles.details, { borderColor: theme.border }]}>
          <ThemedText type="smallBold">{t('adminPayments.title')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('adminPayments.addressUnavailable')}
          </ThemedText>
          {errorUser === userId ? (
            <ThemedText accessibilityRole="alert">{t('adminPayments.loadFailed')}</ThemedText>
          ) : !data ? (
            <ThemedText>{t('common.loading')}</ThemedText>
          ) : (
            <>
              <ThemedText type="small">{data.user.email}</ThemedText>
              <Field
                label={t('adminPayments.selectedCountry')}
                value={country(data.location?.country_code)}
              />
              <Field
                label={t('adminPayments.area')}
                value={data.location?.city ?? t('adminPayments.notAvailable')}
              />
              <Field
                label={t('adminPayments.locationSource')}
                value={
                  data.location
                    ? t(`adminPayments.source.${data.location.source}`)
                    : t('adminPayments.notAvailable')
                }
              />
              <Field
                label={t('adminPayments.locationUpdated')}
                value={date(data.location?.updated_at)}
              />
              <Field
                label={t('adminPayments.bankCountry')}
                value={country(data.bankCountry?.country_code)}
              />
              <Field
                label={t('adminPayments.bankSource')}
                value={
                  data.bankCountry
                    ? t(`adminPayments.source.${data.bankCountry.source}`)
                    : t('adminPayments.notAvailable')
                }
              />
              <Field
                label={t('adminPayments.verifiedAt')}
                value={date(data.bankCountry?.verified_at)}
              />
              {data.bankCountry && data.bankCountry.source !== 'mock' && data.location && (
                <ThemedText
                  type="smallBold"
                  style={{
                    color:
                      data.bankCountry.country_code === data.location.country_code
                        ? theme.text
                        : theme.danger,
                  }}
                >
                  {t(
                    data.bankCountry.country_code === data.location.country_code
                      ? 'adminPayments.match'
                      : 'adminPayments.mismatch',
                  )}
                </ThemedText>
              )}
              {data.lastCountryChange && (
                <Field
                  label={t('adminPayments.correctionReason')}
                  value={data.lastCountryChange.reason}
                />
              )}
              <AdminPaymentCountryEditor
                userId={userId}
                currentCountry={data.bankCountry?.country_code ?? null}
                onSaved={() => {
                  refresh();
                  onCountryUpdated?.();
                }}
              />
              <ThemedText type="smallBold">{t('adminPayments.history')}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t('adminPayments.historyHint')}
              </ThemedText>
              {data.payments.length === 0 && (
                <ThemedText type="small">{t('adminPayments.empty')}</ThemedText>
              )}
              {data.payments.map((row) => (
                <View key={row.id} style={[styles.payment, { borderColor: theme.border }]}>
                  <ThemedText type="smallBold">
                    {row.plan_name ?? t('adminPayments.unknownPlan')} ·{' '}
                    {t(`adminPayments.stage.${paymentStage(row)}`)}
                  </ThemedText>
                  <Field label={t('adminPayments.order')} value={String(row.order_id)} />
                  <Field label={t('adminPayments.created')} value={date(row.created_at)} />
                  <Field
                    label={t('adminPayments.agreedPrice')}
                    value={new Intl.NumberFormat(i18n.resolvedLanguage ?? 'en', {
                      style: 'currency',
                      currency: row.currency,
                    }).format(row.agreed_amount)}
                  />
                  <Field
                    label={t('adminPayments.maximumHold')}
                    value={
                      row.authorized_amount == null
                        ? t('adminPayments.notAvailable')
                        : new Intl.NumberFormat(i18n.resolvedLanguage ?? 'en', {
                            style: 'currency',
                            currency: row.currency,
                          }).format(row.authorized_amount)
                    }
                  />
                  <Field
                    label={t('adminPayments.selectedAtCheckout')}
                    value={country(row.selected_country)}
                  />
                  <Field label={t('adminPayments.cardBank')} value={country(row.issuer_country)} />
                  {row.selected_country &&
                    row.issuer_country &&
                    row.selected_country !== row.issuer_country && (
                      <ThemedText type="smallBold" style={{ color: theme.danger }}>
                        {t('adminPayments.mismatch')}
                      </ThemedText>
                    )}
                  {row.confirmed_at && (
                    <Field label={t('adminPayments.collectedAt')} value={date(row.confirmed_at)} />
                  )}
                  {row.released_at && (
                    <Field label={t('adminPayments.releasedAt')} value={date(row.released_at)} />
                  )}
                </View>
              ))}
              <ThemedText type="small">
                {t('adminPayments.page', {
                  from: data.total ? offset + 1 : 0,
                  to: offset + data.payments.length,
                  total: data.total,
                })}
              </ThemedText>
              <View style={styles.pages}>
                <Button
                  title={t('admin.prev')}
                  variant="secondary"
                  disabled={offset === 0}
                  onPress={() => {
                    setErrorUser(null);
                    setOffset((n) => Math.max(0, n - PAGE_SIZE));
                  }}
                />
                <Button
                  title={t('admin.next')}
                  variant="secondary"
                  disabled={offset + data.payments.length >= data.total}
                  onPress={() => {
                    setErrorUser(null);
                    setOffset((n) => n + PAGE_SIZE);
                  }}
                />
              </View>
            </>
          )}
          <Button title={t('common.refresh')} variant="secondary" onPress={refresh} />
        </View>
      )}
    </View>
  );
}
function Field({ label, value }: { label: string; value: string }) {
  return (
    <ThemedText type="small">
      {label}: {value}
    </ThemedText>
  );
}
const styles = StyleSheet.create({
  panel: { gap: Spacing.two },
  details: { gap: Spacing.two, borderTopWidth: 1, paddingTop: Spacing.three },
  payment: { borderWidth: 1, borderRadius: Spacing.two, padding: Spacing.two, gap: Spacing.one },
  pages: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
