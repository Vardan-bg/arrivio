import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { ChevronDown, CreditCard, Info, Link2, BriefcaseBusiness } from '@/components/icons';

import { router } from 'expo-router';
import { lhref } from '@/lib/i18n/href';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { QueueLiveCounts } from '@/lib/api/queues';
import type { Organization, Queue } from '@/types/entities';

const STATUS_RANK: Record<string, number> = { active: 0, paused: 1, closed: 2 };

function statusColor(status: string, theme: ReturnType<typeof useTheme>) {
  if (status === 'active') return theme.success;
  if (status === 'paused') return theme.warning;
  return theme.textSecondary;
}

/**
 * One queue tile. Grows to fill the row (up to `maxWidth`) so long names show
 * without the old fixed 150px cap, with the live indicators pinned right.
 */
function QueueChip({
  queue,
  live,
  onPress,
  canOperate,
}: {
  queue: Queue;
  live?: QueueLiveCounts;
  onPress: () => void;
  canOperate: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const waiting = live?.waiting ?? 0;
  const serving = (live?.called ?? 0) + (live?.inProgress ?? 0);
  const statusLabel = t(`queue.statusName.${queue.status}`);

  return (
    <View
      style={[styles.chip, { borderColor: theme.border, backgroundColor: theme.backgroundElement }]}
    >
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={[queue.name, statusLabel].filter(Boolean).join(', ')}
        style={{
          flex: 1,
          minWidth: 0,
          flexDirection: 'row',
          alignItems: 'center',
          gap: Spacing.one,
          minHeight: 44,
        }}
      >
        <View style={[styles.dot, { backgroundColor: statusColor(queue.status, theme) }]} />
        <ThemedText type="small" numberOfLines={1} style={styles.chipName}>
          {queue.name}
        </ThemedText>
        <View style={styles.chipMeta}>
          {!queue.organization_id && <Link2 size={13} color={theme.textSecondary} />}
          {queue.is_paid && <CreditCard size={13} color={theme.textSecondary} />}
          {serving > 0 && (
            <View style={[styles.chipBadge, { backgroundColor: theme.info }]}>
              <ThemedText style={styles.chipBadgeText}>{serving}</ThemedText>
            </View>
          )}
          {waiting > 0 && (
            <View style={[styles.chipBadge, { backgroundColor: theme.warning }]}>
              <ThemedText style={styles.chipBadgeText}>{waiting}</ThemedText>
            </View>
          )}
        </View>
      </Pressable>
      {canOperate && queue.status === 'active' ? (
        <Button
          title={t('queue.operate')}
          icon={BriefcaseBusiness}
          variant="secondary"
          accessibilityLabel={t('queue.operateQueue', { name: queue.name })}
          onPress={() => router.push(`${lhref('')}/operator/queues/${queue.id}` as any)}
          style={{ borderRadius: 999, paddingHorizontal: Spacing.two }}
          textStyle={{ fontSize: 12 }}
        />
      ) : null}
    </View>
  );
}

/** Collapsible key for the chip indicators (status, link, paid, live counts). */
function ChipLegend({ serving, waiting }: { serving: number; waiting: number }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [open, setOpen] = useState(false);

  const legendDot = (color: string) => <View style={[styles.dot, { backgroundColor: color }]} />;
  const legendBadge = (color: string, sample: string) => (
    <View style={[styles.chipBadge, { backgroundColor: color }]}>
      <ThemedText style={styles.chipBadgeText}>{sample}</ThemedText>
    </View>
  );

  return (
    <View style={[styles.legend, { borderColor: theme.border }]}>
      <Pressable
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={styles.legendHead}
      >
        <Info size={15} color={theme.textSecondary} />
        <ThemedText type="smallBold" themeColor="textSecondary" style={styles.legendHeadText}>
          {t('home.legendHint')}
        </ThemedText>
        <ChevronDown
          size={16}
          color={theme.textSecondary}
          style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}
        />
      </Pressable>
      {open && (
        <View style={styles.legendItems}>
          <View style={styles.legendItem}>
            {legendDot(theme.success)}
            <ThemedText type="small" themeColor="textSecondary">
              {t('queue.statusName.active')}
            </ThemedText>
          </View>
          <View style={styles.legendItem}>
            {legendDot(theme.warning)}
            <ThemedText type="small" themeColor="textSecondary">
              {t('queue.statusName.paused')}
            </ThemedText>
          </View>
          <View style={styles.legendItem}>
            {legendDot(theme.textSecondary)}
            <ThemedText type="small" themeColor="textSecondary">
              {t('queue.statusName.closed')}
            </ThemedText>
          </View>
          <View style={styles.legendItem}>
            <Link2 size={13} color={theme.textSecondary} />
            <ThemedText type="small" themeColor="textSecondary">
              {t('home.legendDirect')}
            </ThemedText>
          </View>
          <View style={styles.legendItem}>
            <CreditCard size={13} color={theme.textSecondary} />
            <ThemedText type="small" themeColor="textSecondary">
              {t('home.legendPaid')}
            </ThemedText>
          </View>
          <View style={styles.legendItem}>
            {legendBadge(theme.info, String(serving))}
            <ThemedText type="small" themeColor="textSecondary">
              {t('home.legendServing')}
            </ThemedText>
          </View>
          <View style={styles.legendItem}>
            {legendBadge(theme.warning, String(waiting))}
            <ThemedText type="small" themeColor="textSecondary">
              {t('home.legendWaiting')}
            </ThemedText>
          </View>
        </View>
      )}
    </View>
  );
}

function SectionHead({ label, count }: { label: string; count: number }) {
  const theme = useTheme();
  return (
    <View style={styles.sectionHead}>
      <ThemedText type="smallBold" themeColor="textSecondary">
        {label}
      </ThemedText>
      <View style={[styles.sectionCount, { backgroundColor: theme.backgroundElement }]}>
        <ThemedText type="small" themeColor="textSecondary" style={styles.sectionCountText}>
          {count}
        </ThemedText>
      </View>
    </View>
  );
}

type OwnerQueueSectionsProps = {
  org: Organization | null;
  queues: Queue[];
  counts: Record<string, QueueLiveCounts>;
  onOpenQueue: (id: string) => void;
  operatorQueueIds?: string[];
};

/**
 * Organization and direct-link queue lists shared by the owner overview and
 * the Queues tab. The overview keeps its stats and organization card; this is
 * only the part that was split out.
 */
export function OwnerQueueSections({
  org,
  queues,
  counts,
  onOpenQueue,
  operatorQueueIds = [],
}: OwnerQueueSectionsProps) {
  const { t } = useTranslation();

  const { orgQueues, directQueues } = useMemo(() => {
    const sortQueues = (a: Queue, b: Queue) =>
      (STATUS_RANK[a.status] ?? 3) - (STATUS_RANK[b.status] ?? 3);
    return {
      orgQueues: queues.filter((q) => org && q.organization_id === org.id).sort(sortQueues),
      directQueues: queues.filter((q) => !q.organization_id).sort(sortQueues),
    };
  }, [org, queues]);

  const totals = useMemo(() => {
    let waiting = 0;
    let serving = 0;
    for (const q of queues) {
      const c = counts[q.id];
      if (!c) continue;
      waiting += c.waiting;
      serving += c.called + c.inProgress;
    }
    return { waiting, serving };
  }, [queues, counts]);

  return (
    <>
      <ChipLegend serving={totals.serving} waiting={totals.waiting} />

      {org && (
        <View style={styles.section}>
          <SectionHead label={t('home.sectionOrgQueues')} count={orgQueues.length} />
          <View style={styles.chipsRow}>
            {orgQueues.map((q) => (
              <QueueChip
                key={q.id}
                queue={q}
                canOperate={operatorQueueIds.includes(q.id)}
                live={counts[q.id]}
                onPress={() => onOpenQueue(q.id)}
              />
            ))}
          </View>
          {orgQueues.length === 0 && (
            <ThemedText type="small" themeColor="textSecondary">
              {t('home.noOrgQueues')}
            </ThemedText>
          )}
        </View>
      )}

      <View style={styles.section}>
        <SectionHead label={t('home.sectionDirectQueues')} count={directQueues.length} />
        <ThemedText type="small" themeColor="textSecondary">
          {t('home.directHint')}
        </ThemedText>
        <View style={styles.chipsRow}>
          {directQueues.map((q) => (
            <QueueChip
              key={q.id}
              queue={q}
              canOperate={operatorQueueIds.includes(q.id)}
              live={counts[q.id]}
              onPress={() => onOpenQueue(q.id)}
            />
          ))}
        </View>
        {directQueues.length === 0 && (
          <ThemedText type="small" themeColor="textSecondary">
            {t('home.noDirectQueues')}
          </ThemedText>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  legend: { borderRadius: Spacing.three, borderWidth: 1, overflow: 'hidden' },
  legendHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  legendHeadText: { flex: 1 },
  legendItems: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: Spacing.three,
    rowGap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.three,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  section: { gap: Spacing.two },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  sectionCount: {
    minWidth: 22,
    paddingHorizontal: Spacing.one,
    paddingVertical: 1,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionCountText: { fontSize: 12, lineHeight: 16 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 999,
    borderWidth: 1,
    flexGrow: 1,
    flexBasis: 190,
    maxWidth: 400,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  chipName: { flexShrink: 1 },
  chipMeta: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, marginLeft: 'auto' },
  chipBadge: {
    minWidth: 18,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 999,
    alignItems: 'center',
  },
  chipBadgeText: { color: '#ffffff', fontSize: 12, lineHeight: 16, fontWeight: '700' },
});
