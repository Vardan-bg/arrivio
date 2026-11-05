import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/button';
import { attendancePublicHref } from '@/lib/attendance-public-route';
import { lhref } from '@/lib/i18n/href';
import { getQueueModeConfig } from '@/lib/queue-modes';
import type { Queue } from '@/types/entities';

/** Resolve the event date before rendering so the browser can open its real URL. */
export function QueuePublicButton({
  queue,
  locale,
}: {
  queue: Pick<Queue, 'id' | 'mode'>;
  locale: string;
}) {
  const { t } = useTranslation();
  const attendance = getQueueModeConfig(queue.mode).occurrences;
  const key = `${queue.id}:${locale}`;
  const [resolved, setResolved] = useState<{ key: string; href: string } | null>(null);
  useEffect(() => {
    if (!attendance) return;
    let active = true;
    void attendancePublicHref(queue.id, locale)
      .catch(() => null)
      .then((href) => {
        if (active)
          setResolved({ key, href: href ?? lhref(`/owner/queues/${queue.id}/manage`, locale) });
      });
    return () => {
      active = false;
    };
  }, [attendance, key, queue.id, locale]);
  const href = attendance
    ? resolved?.key === key
      ? resolved.href
      : undefined
    : lhref(`/queues/${queue.id}`, locale);
  return <Button title={t('common.open')} variant="secondary" href={href} disabled={!href} />;
}
