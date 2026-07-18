import { Redirect, useLocalSearchParams } from 'expo-router';

export default function OwnerQueuePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={`/owner/queues/${id}/manage` as any} />;
}
