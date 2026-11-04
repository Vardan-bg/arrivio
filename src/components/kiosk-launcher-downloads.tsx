import { useState } from 'react';
import { Platform, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button } from './button';
import { ThemedText } from './themed-text';
import { Spacing } from '@/constants/theme';
import {
  kioskLauncher,
  pairedKioskLauncher,
  type KioskPlatform,
  type LauncherBrowser,
  type LauncherKind,
} from '@/lib/kiosk-launcher';
import { lhref } from '@/lib/i18n/href';
import type { ReceiptPaper } from '@/lib/ticket-printing';

export function KioskLauncherDownloads({
  queueId,
  paper,
  deviceScope,
}: {
  queueId: string;
  paper?: ReceiptPaper;
  deviceScope?: 'terminal' | 'display';
}) {
  const { t } = useTranslation();
  const [error, setError] = useState(false);
  const [expanded, setExpanded] = useState(false);
  if (Platform.OS !== 'web') return null;
  function download(platform: KioskPlatform, kind: LauncherKind, browser: LauncherBrowser) {
    setError(false);
    try {
      const url = new URL(lhref(`/monitor/${encodeURIComponent(queueId)}`), window.location.origin)
        .href;
      const file = deviceScope
        ? pairedKioskLauncher(platform, url, deviceScope, paper, kind, browser)
        : kioskLauncher(platform, url, paper, kind, browser);
      const objectUrl = URL.createObjectURL(
        new Blob([file.content], { type: 'application/octet-stream' }),
      );
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = file.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
    } catch {
      setError(true);
    }
  }
  if (deviceScope && !expanded)
    return (
      <Button
        title={t('queue.printing.launcherTitle')}
        variant="secondary"
        accessibilityState={{ expanded: false }}
        onPress={() => setExpanded(true)}
      />
    );
  return (
    <View style={{ gap: Spacing.two }}>
      <ThemedText type="smallBold">{t('queue.printing.launcherTitle')}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {t('queue.printing.launcherHint')}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {t('queue.printing.launcherFirefoxNote')}
      </ThemedText>
      {paper ? (
        <ThemedText type="small" themeColor="textSecondary">
          {t('queue.printing.launcherPaper', {
            width: paper.widthMm,
            height: paper.heightMm,
          })}
        </ThemedText>
      ) : null}
      {deviceScope !== 'display' ? (
        <View style={{ gap: Spacing.one }}>
          <ThemedText type="smallBold">{t('queue.printing.launcherSetupFile')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('queue.printing.launcherSetup')}
          </ThemedText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
            <Button
              title={t('queue.printing.launcherWindowsFirefox')}
              variant="secondary"
              onPress={() => download('windows', 'setup', 'firefox')}
            />
            <Button
              title={t('queue.printing.launcherLinuxFirefox')}
              variant="secondary"
              onPress={() => download('linux', 'setup', 'firefox')}
            />
            <Button
              title={t('queue.printing.launcherWindowsChrome')}
              variant="secondary"
              onPress={() => download('windows', 'setup', 'chrome')}
            />
            <Button
              title={t('queue.printing.launcherLinuxChrome')}
              variant="secondary"
              onPress={() => download('linux', 'setup', 'chrome')}
            />
          </View>
        </View>
      ) : null}
      <View style={{ gap: Spacing.one }}>
        <ThemedText type="smallBold">{t('queue.printing.launcherMonitorFile')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('queue.printing.launcherRun')}
        </ThemedText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
          <Button
            title={t('queue.printing.launcherWindowsFirefox')}
            variant="secondary"
            onPress={() => download('windows', 'monitor', 'firefox')}
          />
          <Button
            title={t('queue.printing.launcherLinuxFirefox')}
            variant="secondary"
            onPress={() => download('linux', 'monitor', 'firefox')}
          />
          <Button
            title={t('queue.printing.launcherWindowsChrome')}
            variant="secondary"
            onPress={() => download('windows', 'monitor', 'chrome')}
          />
          <Button
            title={t('queue.printing.launcherLinuxChrome')}
            variant="secondary"
            onPress={() => download('linux', 'monitor', 'chrome')}
          />
        </View>
      </View>
      {error && <ThemedText accessibilityRole="alert">{t('common.error')}</ThemedText>}
    </View>
  );
}
