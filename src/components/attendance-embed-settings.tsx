import { useEffect, useState } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { PremiumLabel, PremiumLock } from '@/components/premium';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing, contentColumn } from '@/constants/theme';
import { useLocale } from '@/contexts/locale';
import { useTheme } from '@/hooks/use-theme';
import { attendanceEmbedSnippet, attendanceEmbedUrl } from '@/lib/attendance-embed';
import { copyText } from '@/lib/clipboard';
import { getAccountSubscription } from '@/lib/api/account';
import { getAttendanceOccurrence, type AttendanceOccurrence } from '@/lib/api/attendance';
import { formatDateTime } from '@/lib/datetime';

/** Owner tool: copy a responsive iframe snippet for one attendance date. */
export function AttendanceEmbedSettings({ occurrenceId }: { occurrenceId: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { locale } = useLocale();
  const [occurrence, setOccurrence] = useState<AttendanceOccurrence | null>(null);
  const [copied, setCopied] = useState(false);
  const [finished, setFinished] = useState(false);
  const [premiumLocked, setPremiumLocked] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getAccountSubscription('owner').then(
      (value) => {
        if (active) setPremiumLocked(value.features.attendance_embed !== true);
      },
      () => {
        // Fail open; the public embed status still enforces the plan.
        if (active) setPremiumLocked(false);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void getAttendanceOccurrence(occurrenceId, locale).then(
      (value) => {
        if (!active) return;
        setOccurrence(value);
        setFinished(
          value.status === 'cancelled' || new Date(value.endsAt).getTime() <= Date.now(),
        );
      },
      (reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : t('embed.error'));
      },
    );
    return () => {
      active = false;
    };
  }, [occurrenceId, locale, t]);

  const snippet = occurrence
    ? attendanceEmbedSnippet(occurrence.id, locale, occurrence.queueName)
    : '';
  const embedUrl = occurrence ? attendanceEmbedUrl(occurrence.id, locale) : '';

  async function openPreview() {
    if (!embedUrl) return;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.open(embedUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    await Linking.openURL(embedUrl);
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <ThemedText type="title">{t('embed.title')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('embed.intro')}
        </ThemedText>
        {premiumLocked !== false && (
          <PremiumLabel locked>{t('premium.embedTitle')}</PremiumLabel>
        )}
        <PremiumLock locked={premiumLocked !== false}>
          <View style={styles.lockedBody}>
            {error && <ThemedText style={{ color: theme.danger }}>{error}</ThemedText>}
        {occurrence && (
          <ThemedText type="small">
            {occurrence.queueName} · {formatDateTime(occurrence.startsAt, locale)}
          </ThemedText>
        )}
        {finished && (
          <ThemedText type="small" style={{ color: theme.warning }}>
            {t('embed.unavailable')}
          </ThemedText>
        )}
        <ThemedView style={[styles.section, { borderColor: theme.border }]}>
          <ThemedText type="smallBold">{t('embed.snippetTitle')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('embed.snippetHelp')}
          </ThemedText>
          <ThemedInput
            value={snippet}
            editable={false}
            multiline
            numberOfLines={5}
            style={styles.snippet}
          />
          <View style={styles.actions}>
            <Button
              title={copied ? t('embed.copied') : t('embed.copy')}
              disabled={!snippet}
              onPress={() => {
                void copyText(snippet);
                setCopied(true);
              }}
            />
            <Button
              title={t('embed.openPreview')}
              variant="secondary"
              disabled={!embedUrl}
              onPress={openPreview}
            />
          </View>
          <ThemedText type="small" themeColor="textSecondary">
            {t('embed.frameHelp')}
          </ThemedText>
        </ThemedView>
          </View>
        </PremiumLock>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: {
    padding: Spacing.four,
    gap: Spacing.two,
    ...contentColumn(),
  },
  lockedBody: { gap: Spacing.two },
  section: {
    borderWidth: 1,
    borderRadius: 10,
    padding: Spacing.three,
    gap: Spacing.two,
    backgroundColor: 'transparent',
  },
  snippet: { minHeight: 120, fontFamily: 'monospace', fontSize: 12, textAlignVertical: 'top' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
