import { useCallback, useState } from 'react';
import { Platform } from 'react-native';
import { useTranslation } from 'react-i18next';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { LaunchActions, LaunchCard, LaunchLayout } from '@/components/launch-layout';
import { SegmentedControl } from '@/components/segmented-control';
import { KioskLauncherDownloads } from '@/components/kiosk-launcher-downloads';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedInput } from '@/components/themed-input';
import { QRCodeDisplay } from '@/components/qr-code';
import { getQueueLaunch, type LaunchData } from '@/lib/api/queue-launch';
import {
  getPairedDevices,
  approveDevicePairing,
  revokePairedDevice,
  extendPairedDevice,
  type PairedDevice,
  type DeviceScope,
} from '@/lib/api/queue-devices';
import { queueReadiness } from '@/lib/queue-readiness';
import { getQueueModeConfig } from '@/lib/queue-modes';
import { publicPageUrl } from '@/lib/public-url';
import { copyText } from '@/lib/clipboard';
import { lhref } from '@/lib/i18n/href';

export default function WorkplacesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const [data, setData] = useState<LaunchData | null>(null);
  const [sessions, setSessions] = useState<PairedDevice[]>([]);
  const [scope, setScope] = useState<DeviceScope>('terminal');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0);
  const load = useCallback(async () => {
    const [launch, devices] = await Promise.all([getQueueLaunch(id), getPairedDevices(id)]);
    setData(launch);
    setSessions(devices.sessions);
    setNow(Date.now());
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      void load().catch(() => setError(true));
    }, [load]),
  );
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(false);
    setMessage('');
    try {
      await action();
      await load();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  async function copy(value: string) {
    setMessage((await copyText(value)) ? t('launch.copied') : t('launch.copyFailed'));
  }
  const mode = getQueueModeConfig(data?.queue.mode);
  const visitorUrl = publicPageUrl(`/${mode.occurrences ? 'events' : 'queues'}/${id}`);
  const deviceUrl = publicPageUrl(`/device?scope=${scope}&queue=${id}`);
  const operatorUrl = publicPageUrl(`/queues/${id}/operator`);
  const open = (route: string) => router.push(lhref(`/owner/queues/${id}/${route}`) as never);
  return (
    <LaunchLayout title={t('launch.workplaces')}>
      {error ? (
        <>
          <ThemedText accessibilityRole="alert">{t('launch.device.error')}</ThemedText>
          <Button title={t('common.retry')} onPress={() => void run(async () => {})} />
        </>
      ) : null}
      {message ? <ThemedText accessibilityLiveRegion="polite">{message}</ThemedText> : null}
      {!data && !error ? <ThemedText>{t('common.loading')}</ThemedText> : null}
      {data ? (
        <>
          <ThemedText type="subtitle">{data.queue.name}</ThemedText>
          <Button title={t('launch.title')} variant="ghost" onPress={() => open('launch')} />
          <ThemedText>{t('launch.optionalEquipment')}</ThemedText>
          <LaunchCard title={t('launch.visitor')}>
            <ThemedText>{t('launch.workplace.visitor')}</ThemedText>
            {data.queue.status !== 'active' ? <ThemedText>{t('launch.device.inactiveLink')}</ThemedText> : null}
            <ThemedText selectable type="small">
              {visitorUrl}
            </ThemedText>
            <LaunchActions>
              <Button
                title={t('launch.copy')}
                variant="secondary"
                onPress={() => void copy(visitorUrl)}
              />
              <Button
                title={t('launch.preview')}
                variant="secondary"
                disabled={data.queue.status !== 'active'}
                onPress={() =>
                  router.push(lhref(`/${mode.occurrences ? 'events' : 'queues'}/${id}`) as never)
                }
              />
            </LaunchActions>
            <QRCodeDisplay data={visitorUrl} size={160} />
          </LaunchCard>
          <LaunchCard title={t('launch.workplace.staffTitle')}>
            <ThemedText>{t('launch.workplace.staff')}</ThemedText>
            <LaunchActions>
              <Button
                title={t('launch.steps.staff')}
                variant="secondary"
                onPress={() => open('operators')}
              />
              {queueReadiness(data, now).ownOperator && data.queue.status === 'active' ? (
                <Button
                  title={t('launch.myWorkspace')}
                  onPress={() => router.push(lhref(`/operator/queues/${id}`) as never)}
                />
              ) : null}
              <Button
                title={t('launch.copyStaff')}
                variant="secondary"
                onPress={() => void copy(operatorUrl)}
              />
            </LaunchActions>
          </LaunchCard>
          <LaunchCard title={t('launch.device.title')}>
            <SegmentedControl
              value={scope}
              onChange={(value) => setScope(value as DeviceScope)}
              options={(
                ['terminal', ...(!mode.occurrences ? ['display'] : [])] as DeviceScope[]
              ).map((value) => ({ value, label: t(`launch.device.scope.${value}`) }))}
            />
            <ThemedText>{t(`launch.device.${scope}`)}</ThemedText>
            <ThemedText>{t('launch.device.instructions')}</ThemedText>
            {data.queue.status !== 'active' ? <ThemedText>{t('launch.device.inactiveLink')}</ThemedText> : null}
            <ThemedText type="small">{t('launch.device.sessionIsolation')}</ThemedText>
            <ThemedText selectable>{deviceUrl}</ThemedText>
            <QRCodeDisplay data={deviceUrl} size={160} />
            <LaunchActions>
              <Button
                title={t('launch.copy')}
                variant="secondary"
                onPress={() => void copy(deviceUrl)}
              />
              <Button
                title={t('launch.device.open')}
                variant="secondary"
                onPress={() => {
                  if (Platform.OS === 'web')
                    window.open(deviceUrl, '_blank', 'noopener,noreferrer');
                  else router.push(lhref(`/device?scope=${scope}&queue=${id}`) as never);
                }}
              />
            </LaunchActions>
            <KioskLauncherDownloads queueId={id} deviceScope={scope} />
            <ThemedText type="small">{t('launch.device.hardware')}</ThemedText>
            <ThemedInput
              value={code}
              onChangeText={setCode}
              accessibilityLabel={t('launch.device.code')}
              placeholder={t('launch.device.code')}
              autoCapitalize="characters"
              maxLength={16}
            />
            <ThemedInput
              value={name}
              onChangeText={setName}
              accessibilityLabel={t('launch.device.name')}
              placeholder={t('launch.device.name')}
              maxLength={80}
            />
            <Button
              title={t('launch.device.approve')}
              loading={busy}
              disabled={!code.trim() || !name.trim()}
              onPress={() =>
                void run(async () => {
                  await approveDevicePairing(id, code, name, scope);
                  setCode('');
                  setName('');
                  setMessage(t('launch.device.approved'));
                })
              }
            />
          </LaunchCard>
          <LaunchCard title={t('launch.device.sessions')}>
            <Button
              title={t('common.refresh')}
              variant="secondary"
              onPress={() => void run(async () => {})}
            />
            {!sessions.length ? <ThemedText>{t('launch.device.noSessions')}</ThemedText> : null}
            {sessions.map((session) => (
              <LaunchCard key={session.id} title={session.name}>
                <ThemedText>{t(`launch.device.scope.${session.scope}`)}</ThemedText>
                <ThemedText type="small">
                  {session.expires_at ? t('launch.device.expires', {date:new Date(session.expires_at).toLocaleString()}) : t('launch.device.unlimited')}
                </ThemedText>
                <ThemedText type="small">
                  {session.last_seen_at
                    ? t('launch.device.lastSeen', {
                        date: new Date(session.last_seen_at).toLocaleString(),
                      })
                    : t('launch.device.notSeen')}
                </ThemedText>
                {session.revoked_at || (session.expires_at !== null && Date.parse(session.expires_at) <= now) ? (
                  <ThemedText>{t('launch.device.ended')}</ThemedText>
                ) : (
                  <LaunchActions>
                  {(['7','30','never'] as const).filter(duration=> duration !== 'never' || session.expires_at !== null).map(duration=><Button key={duration} title={t(`launch.device.extend.${duration}`)} variant="secondary" disabled={busy} onPress={()=>void run(()=>extendPairedDevice(id,session.id,duration))} />)}
                  <Button
                    title={t('launch.device.revoke')}
                    variant="secondary"
                    disabled={busy}
                    onPress={() => void run(() => revokePairedDevice(id, session.id))}
                  />
                  </LaunchActions>
                )}
              </LaunchCard>
            ))}
          </LaunchCard>
          <LaunchCard title={t('launch.print.title')}>
            <ThemedText>{t('launch.print.onDevice')}</ThemedText>
            <Button
              title={t('launch.print.legacy')}
              variant="secondary"
              onPress={() => open('manage')}
            />
          </LaunchCard>
        </>
      ) : null}
    </LaunchLayout>
  );
}
