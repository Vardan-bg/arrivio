import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { useAuth } from '@/contexts/auth';
import { getMyOrganization } from '@/lib/api/organizations';
import {
  getMyOperatorQueues,
  getMyQueues,
  getQueuesLiveCounts,
  type QueueLiveCounts,
} from '@/lib/api/queues';
import type { Organization, Queue } from '@/types/entities';

/**
 * Everything the owner overview and the Queues tab need: the account's
 * organization, every owned queue and the live ticket counts. Shared so the
 * bottom-tab split does not fork the loading behavior.
 */
export function useOwnerQueues() {
  const { user } = useAuth();
  const [org, setOrg] = useState<Organization | null>(null);
  const [queues, setQueues] = useState<Queue[]>([]);
  const [counts, setCounts] = useState<Record<string, QueueLiveCounts>>({});
  const [operatorQueueIds, setOperatorQueueIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    const [orgData, queuesData, operatorQueues] = await Promise.all([
      getMyOrganization(),
      getMyQueues(user.id),
      getMyOperatorQueues().catch(() => []),
    ]);
    setOperatorQueueIds(operatorQueues.map((queue) => queue.id));
    setOrg(orgData);
    setQueues(queuesData);
    if (queuesData.length > 0) {
      setCounts(await getQueuesLiveCounts(queuesData.map((q) => q.id)));
    } else {
      setCounts({});
    }
  }, [user]);

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      load()
        .catch(() => {})
        .finally(() => setLoading(false));
    }, [user, load]),
  );

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } catch {
      // Keep the last good queues on a failed refresh.
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  return { org, queues, counts, operatorQueueIds, loading, refreshing, refresh };
}
