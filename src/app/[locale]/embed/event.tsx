import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { AttendanceEmbed } from '@/components/attendance-embed';
import { NoIndexHead } from '@/components/no-index-head';
import { ThemedText } from '@/components/themed-text';

export default function EmbedEventScreen() {
  const { t } = useTranslation();
  const { eventId } = useLocalSearchParams<{ eventId?: string }>();
  return (
    <>
      <NoIndexHead />
      <Stack.Screen options={{ headerShown: false }} />
      {eventId ? (
        <AttendanceEmbed eventId={eventId} />
      ) : (
        <ThemedText style={{ padding: 16 }}>{t('common.notFound')}</ThemedText>
      )}
    </>
  );
}
