import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { LaunchActions, LaunchCard, LaunchLayout } from '@/components/launch-layout';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedInput } from '@/components/themed-input';
import { ProcessGuide } from '@/components/process-guide';
import { getQueueLaunch, setupOwnService, type LaunchData } from '@/lib/api/queue-launch';
import { queueReadiness } from '@/lib/queue-readiness';
import { ApiError } from '@/lib/api-client';
import { updateQueue } from '@/lib/api/queues';
import { getQueueModeConfig } from '@/lib/queue-modes';
import { lhref } from '@/lib/i18n/href';
import { useAuth } from '@/contexts/auth';

export default function QueueLaunchScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const { refreshProfile } = useAuth();
  const [data, setData] = useState<LaunchData | null>(null);
  const [now, setNow] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [demo, setDemo] = useState(false);
  const load = useCallback(async () => {
    setError(null);
    const result = await getQueueLaunch(id);
    setData(result);
    setNow(Date.now());
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void load().catch(() => {
        if (alive) setError('launch.loadError');
      });
      return () => {
        alive = false;
      };
    }, [load]),
  );
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.code === 'service_has_children'
          ? 'launch.solo.hierarchy'
          : 'launch.loadError',
      );
    } finally {
      setBusy(false);
    }
  }
  const open = (route: string) => router.push(lhref(`/owner/queues/${id}/${route}`) as never);
  const readiness = data ? queueReadiness(data, now) : null;
  const mode = getQueueModeConfig(data?.queue.mode);
  return (
    <LaunchLayout title={t('launch.title')}>
      {error ? (
        <>
          <ThemedText accessibilityRole="alert">{t(error)}</ThemedText>
          <Button title={t('common.retry')} onPress={() => void run(async () => {})} />
        </>
      ) : null}
      {!data && !error ? <ThemedText>{t('common.loading')}</ThemedText> : null}
      {data && readiness ? (
        <>
          <ThemedText type="subtitle">{data.queue.name}</ThemedText>
          <ThemedText>
            {t(mode.occurrences ? 'launch.flow.attendance' : 'launch.flow.booking')}
          </ThemedText>
          <LaunchActions>
            <Button
              title={t('launch.settings')}
              variant="secondary"
              onPress={() => open('manage')}
            />
            <Button
              title={t('launch.workplaces')}
              variant="secondary"
              onPress={() => open('workplaces')}
            />
            <Button
              title={t('launch.visitor')}
              variant="secondary"
              disabled={!readiness.reception}
              onPress={() =>
                router.push(lhref(`/${mode.occurrences ? 'events' : 'queues'}/${id}`) as never)
              }
            />
            {readiness.ownOperator && readiness.reception ? (
              <Button
                title={t('launch.myWorkspace')}
                onPress={() => router.push(lhref(`/operator/queues/${id}`) as never)}
              />
            ) : null}
          </LaunchActions>
          <LaunchCard title={t('launch.reception')}>
            <ThemedText accessibilityLiveRegion="polite">
              {t(`launch.registration.${!readiness.reception ? 'paused' : readiness.registration}`)}
            </ThemedText>
            <ThemedText type="small">
              {t(data.queue.visibility === 'listed' ? 'launch.listed' : 'launch.unlisted')}
            </ThemedText>
            {!readiness.reception && readiness.canActivate && data.queue.status !== 'closed' ? (
              <Button
                title={t('launch.activate')}
                loading={busy}
                onPress={() => void run(() => updateQueue(id, { status: 'active' }))}
              />
            ) : null}
            {data.queue.status === 'closed' ? (
              <Button
                title={t('launch.reviewStatus')}
                variant="secondary"
                onPress={() => open('manage')}
              />
            ) : null}
            {!readiness.canActivate ? <ThemedText>{t('launch.staffRequired')}</ThemedText> : null}
            {readiness.next ? (
              <Button
                title={t('launch.next', { step: t(`launch.steps.${readiness.next.id}`) })}
                onPress={() => open(readiness.next!.route)}
              />
            ) : null}
          </LaunchCard>
          <LaunchCard title={t('launch.prepare')}>
            {readiness.steps.map((step) => (
              <Button
                key={step.id}
                title={`${step.done ? '\u2713' : '\u25CB'} ${t(`launch.steps.${step.id}`)}`}
                variant="secondary"
                onPress={() => open(step.route)}
              />
            ))}
            {mode.occurrences ? (
              <ThemedText type="small">
                {t('launch.pageStatus', {
                  draft: data.publication?.draft_revision ?? 0,
                  published: data.publication?.published_revision ?? t('launch.defaultPage'),
                })}
              </ThemedText>
            ) : null}
          </LaunchCard>
          {mode.assignments && !readiness.staffed ? (
            <LaunchCard title={t('launch.solo.title')}>
              <ThemedText>{t('launch.solo.hint')}</ThemedText>
              <ThemedInput
                value={name}
                onChangeText={setName}
                accessibilityLabel={t('launch.solo.name')}
                placeholder={t('launch.solo.name')}
              />
              <Button
                title={t('launch.solo.action')}
                disabled={!name.trim()}
                loading={busy}
                onPress={() =>
                  void run(async () => {
                    await setupOwnService(id, name);
                    await refreshProfile();
                  })
                }
              />
            </LaunchCard>
          ) : null}
          {mode.occurrences ? (
            <LaunchCard title={t('launch.entrance.title')}>
              <ThemedText>
                {t(readiness.entranceReady ? 'launch.entrance.ready' : 'launch.entrance.missing')}
              </ThemedText>
              <ThemedText type="small">{t('launch.entrance.independent')}</ThemedText>
              <Button
                title={t('launch.steps.staff')}
                variant="secondary"
                onPress={() => open('operators')}
              />
            </LaunchCard>
          ) : null}
          <ThemedText type="small" themeColor="textSecondary">
            {t('launch.optionalEquipment')}
          </ThemedText>
          <LaunchActions>
            <Button
              title={t('launch.how')}
              variant="ghost"
              onPress={() => router.push(lhref('/how-it-works') as never)}
            />
            <Button
              title={t('launch.demo.title')}
              variant="ghost"
              accessibilityState={{ expanded: demo }}
              onPress={() => setDemo(!demo)}
            />
          </LaunchActions>
          {demo ? <ProcessGuide mode={data.queue.mode} /> : null}
        </>
      ) : null}
    </LaunchLayout>
  );
}
