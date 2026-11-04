import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { DecorativeImage } from '@/components/decorative-image';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useTheme } from '@/hooks/use-theme';
import { pickAndUploadCover } from '@/lib/upload-image';

type QueueCoverPickerProps = {
  value: string | null;
  onChange: (url: string | null) => void;
  disabled?: boolean;
};

/**
 * Optional cover image control shared by the queue create wizard and the
 * owner manage screen. Upload happens on pick: the resulting public URL is
 * held in parent state and saved with the queue row.
 */
export function QueueCoverPicker({ value, onChange, disabled }: QueueCoverPickerProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { user } = useAuth();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handlePick() {
    if (!user || uploading) return;
    setUploading(true);
    setError(null);
    try {
      const url = await pickAndUploadCover(user.id);
      if (url) onChange(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('queue.coverError'));
    } finally {
      setUploading(false);
    }
  }

  return (
    <View style={styles.container}>
      <ThemedText type="small">{t('queue.coverLabel')}</ThemedText>
      <View style={[styles.preview, { borderColor: theme.border }]}>
        {value ? (
          <DecorativeImage
            source={{ uri: value }}
            style={styles.image}
            contentFit="cover"
          />
        ) : (
          <ThemedText type="small" style={styles.hint}>
            {t('queue.coverHint')}
          </ThemedText>
        )}
      </View>
      <View style={styles.row}>
        <Button
          title={value ? t('queue.coverChange') : t('queue.coverAdd')}
          variant="secondary"
          onPress={handlePick}
          loading={uploading}
          disabled={disabled || !user}
        />
        {value && (
          <Button
            title={t('queue.coverRemove')}
            variant="danger"
            onPress={() => onChange(null)}
            disabled={uploading}
          />
        )}
      </View>
      {error && (
        <ThemedText type="small" style={styles.error}>
          {error}
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: Spacing.two },
  preview: {
    width: 220,
    height: 124,
    borderRadius: Spacing.three,
    borderWidth: 1,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  image: { width: '100%', height: '100%' },
  hint: { textAlign: 'center', paddingHorizontal: Spacing.three },
  row: { flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' },
  error: { color: '#b91c1c' },
});
