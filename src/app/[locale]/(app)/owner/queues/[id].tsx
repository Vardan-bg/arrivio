import { Redirect, useLocalSearchParams } from 'expo-router';

import { lhref } from '@/lib/i18n/href';

export default function OwnerQueuePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={lhref(`/owner/queues/${id}/manage`) as any} />;
}
