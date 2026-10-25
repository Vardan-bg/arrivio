import { useCallback, useRef, useState } from 'react';
import { Switch, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  getAdminSupportBotSettings,
  setAdminSupportBotsEnabled,
  type AdminSupportBotSettings,
} from '@/lib/api/admin';

export function AdminSupportBots() {
  const { t } = useTranslation();
  const theme = useTheme();
  const [settings, setSettings] = useState<AdminSupportBotSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const revision = useRef(0);
  const saving = useRef(false);
  const load = useCallback(async () => {
    const current = ++revision.current;
    setBusy(true);
    setError(null);
    try {
      const result = await getAdminSupportBotSettings();
      if (current === revision.current) setSettings(result);
    } catch {
      if (current === revision.current) {
        setSettings(null);
        setError('adminSupportBots.loadFailed');
      }
    } finally {
      if (current === revision.current) setBusy(false);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void load();
      return () => {
        revision.current++;
      };
    }, [load]),
  );

  async function toggle(enabled: boolean) {
    if (!settings || busy || saving.current) return;
    saving.current = true;
    const current = ++revision.current;
    setBusy(true);
    setError(null);
    try {
      const result = await setAdminSupportBotsEnabled(enabled);
      if (current === revision.current) setSettings(result);
    } catch {
      // A lost acknowledgement can follow a successful save. Re-read the server;
      // never display an assumed global on/off state after a network error.
      const actual = await getAdminSupportBotSettings().catch(() => null);
      if (current === revision.current) {
        setSettings(actual);
        setError('adminSupportBots.saveFailed');
      }
    } finally {
      saving.current = false;
      if (current === revision.current) setBusy(false);
    }
  }
  return (
    <ThemedView
      style={{
        borderWidth: 1,
        borderColor: theme.border,
        borderRadius: Spacing.three,
        padding: Spacing.three,
        gap: Spacing.two,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
        <ThemedText type="smallBold" style={{ flex: 1 }}>
          {t('adminSupportBots.title')}
        </ThemedText>
        <Switch
          accessibilityLabel={t('adminSupportBots.toggle')}
          value={settings?.enabled ?? false}
          disabled={busy || !settings}
          onValueChange={(enabled) => void toggle(enabled)}
        />
      </View>
      <ThemedText type="small">{t('adminSupportBots.help')}</ThemedText>
      {settings && (
        <ThemedText type="smallBold">
          {t(settings.enabled ? 'adminSupportBots.on' : 'adminSupportBots.off')}
        </ThemedText>
      )}
      {settings && !settings.configured && (
        <ThemedText type="small">{t('adminSupportBots.disconnected')}</ThemedText>
      )}
      {busy && <ThemedText type="small">{t('common.loading')}</ThemedText>}
      {error && (
        <ThemedText type="small" accessibilityRole="alert">
          {t(error)}
        </ThemedText>
      )}
      {error && (
        <Button
          title={t('common.retry')}
          variant="secondary"
          disabled={busy}
          onPress={() => void load()}
        />
      )}
    </ThemedView>
  );
}
