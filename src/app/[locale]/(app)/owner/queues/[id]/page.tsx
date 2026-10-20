import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { AttendancePageEditor } from '@/components/attendance-page-editor';
import { ThemedText } from '@/components/themed-text';
import { useAuth } from '@/contexts/auth';
import { useLocale } from '@/contexts/locale';
import { getQueueById, type Queue } from '@/lib/api/queues';
import { getNextAttendanceOccurrence, type AttendanceOccurrence } from '@/lib/api/attendance';
import { lhref } from '@/lib/i18n/href';
import { getQueueModeConfig } from '@/lib/queue-modes';

export default function AttendancePageEditorScreen() {
  const { id, locale = 'en' } = useLocalSearchParams<{ id: string; locale: string }>();
  const router = useRouter();
  const { t } = useTranslation();
  const { user } = useAuth();
  const { languages } = useLocale();
  const [previewLocale, setPreviewLocale] = useState(locale);
  const [data, setData] = useState<{
    queue: Queue;
    occurrence: AttendanceOccurrence | null;
  } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    if (!id || !user) return;
    Promise.all([getQueueById(id, previewLocale), getNextAttendanceOccurrence(id, previewLocale)])
      .then(([queue, occurrence]) => {
        if (!active) return;
        if (!queue || !getQueueModeConfig(queue.mode).pageBuilder || queue.owner_id !== user.id) {
          setFailed(true);
          return;
        }
        setData({ queue, occurrence });
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [id, previewLocale, user]);
  const queue = data?.queue;
  return (
    <SafeAreaView edges={['left', 'right', 'bottom']} style={{ flex: 1 }}>
      <Stack.Screen options={{ title: t('attendancePage.title') }} />
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        {queue ? (
          <AttendancePageEditor
            key={id}
            queueId={id}
            locale={locale}
            sourceLocale={queue.default_locale}
            languages={languages}
            onPreviewLocaleChange={setPreviewLocale}
            context={{
              queueId: id,
              title: queue.name || '',
              description: queue.description,
              category: queue.category,
              coverImageUrl: queue.cover_image_url,
              organizer: queue.organization_name,
              venue: [
                data?.occurrence?.address ?? queue.address,
                data?.occurrence?.city ?? queue.city,
                data?.occurrence?.stateRegion ?? queue.state_region,
                data?.occurrence?.postcode ?? queue.postcode,
                data?.occurrence?.country ?? queue.country,
              ]
                .filter(Boolean)
                .join(', '),
              startsAt: data?.occurrence?.startsAt,
              endsAt: data?.occurrence?.endsAt,
              timezone: data?.occurrence?.timezone,
              capacity: data?.occurrence?.capacity,
              goingCount: data?.occurrence?.goingCount,
              status: data?.occurrence?.status,
              isPaid: queue.is_paid,
              ticketPrice: queue.ticket_price,
              currency: queue.currency,
            }}
            onEditEvent={() => router.push(lhref(`/owner/queues/${id}/manage`, locale) as never)}
            onOpenPublic={
              data?.occurrence
                ? () => router.push(lhref(`/events/${data.occurrence!.id}`, previewLocale) as never)
                : undefined
            }
          />
        ) : (
          <ThemedText style={{ padding: 20 }}>
            {t(failed ? 'common.notFound' : 'common.loading')}
          </ThemedText>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
