import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { router } from 'expo-router';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { getQueueModeConfig } from '@/lib/queue-modes';
import { lhref } from '@/lib/i18n/href';
import { Spacing } from '@/constants/theme';

export function WorkspaceHelp({
  mode,
  queueId,
  terminal = false,
  isOwner = false,
}: {
  mode?: string;
  queueId?: string;
  terminal?: boolean;
  isOwner?: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const kind = terminal
    ? 'terminal'
    : getQueueModeConfig(mode).occurrences
      ? 'attendance'
      : 'booking';
  return (
    <View style={{ gap: Spacing.two, padding: Spacing.two }}>
      <Button
        title={t('launch.help.title')}
        variant="ghost"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
      />
      {open ? <ThemedText type="small">{t(`launch.help.${kind}`)}</ThemedText> : null}
      {!terminal && isOwner && queueId ? (
        <Button
          title={t('launch.backToOwner')}
          variant="secondary"
          onPress={() => router.push(lhref(`/owner/queues/${queueId}/launch`) as never)}
        />
      ) : null}
    </View>
  );
}
