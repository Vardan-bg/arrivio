import { useEffect, useState } from 'react';
import { Redirect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NoIndexHead } from '@/components/no-index-head';
import { PublicLink } from '@/components/public-link';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { attendancePublicHref } from '@/lib/attendance-public-route';
import { lhref } from '@/lib/i18n/href';

/** Compatibility only: attendance has event pages, never a second queue view. */
export function AttendanceQueueRedirect({ queueId, locale }: { queueId: string; locale: string }) {
  const { t } = useTranslation();
  const [result, setResult] = useState<{
    key: string;
    href: string | null;
    failed?: boolean;
  } | null>(null);
  const key = `${queueId}:${locale}`;
  const current = result?.key === key ? result : null;
  useEffect(() => {
    let active = true;
    void attendancePublicHref(queueId, locale)
      .then((href) => {
        if (active) setResult({ key, href });
      })
      .catch(() => {
        if (active) setResult({ key, href: null, failed: true });
      });
    return () => {
      active = false;
    };
  }, [queueId, locale, key]);
  return (
    <>
      <NoIndexHead />
      {current?.href ? (
        <Redirect href={current.href as never} />
      ) : (
        <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
          <ThemedView style={{ flex: 1, padding: Spacing.three, gap: Spacing.three }}>
            <ThemedText>
              {t(
                current?.failed
                  ? 'common.error'
                  : current
                    ? 'attendance.dates.empty'
                    : 'common.loading',
              )}
            </ThemedText>
            <PublicLink href={lhref('/browse', locale)} label={t('browse.title')}>
              <ThemedText type="linkPrimary">{t('browse.title')}</ThemedText>
            </PublicLink>
          </ThemedView>
        </SafeAreaView>
      )}
    </>
  );
}
