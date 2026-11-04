import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { DecorativeImage } from '@/components/decorative-image';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useTheme } from '@/hooks/use-theme';
import { uploadCoverData } from '@/lib/upload-image';

type QueueCoverPickerProps = {
  value: string | null;
  onChange: (url: string | null) => void;
  disabled?: boolean;
};

/**
 * Web cover control: a real file input plus drag & drop (the native picker
 * path opens the OS library instead). Upload happens on pick; the resulting
 * public URL is held in parent state and saved with the queue row.
 */
export function QueueCoverPicker({ value, onChange, disabled }: QueueCoverPickerProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { user } = useAuth();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  async function upload(file: File) {
    if (!user || uploading || disabled) return;
    setUploading(true);
    setError(null);
    try {
      const url = await uploadCoverData(file, user.id, file.type || 'image/jpeg');
      onChange(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('queue.coverError'));
    } finally {
      setUploading(false);
    }
  }

  return (
    <View style={styles.container}>
      <ThemedText type="small">{t('queue.coverLabel')}</ThemedText>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (file) void upload(file);
        }}
        style={{
          width: 220,
          height: 124,
          borderRadius: Spacing.three,
          border: `1px dashed ${dragging ? theme.primary : theme.border}`,
          background: dragging ? theme.backgroundSelected : 'transparent',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        {value ? (
          <DecorativeImage
            source={{ uri: value }}
            style={styles.image}
            contentFit="cover"
          />
        ) : (
          <span
            style={{
              color: theme.textSecondary,
              fontSize: 12,
              lineHeight: '16px',
              textAlign: 'center',
              padding: '0 12px',
            }}
          >
            {t('queue.coverHint')}
          </span>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void upload(file);
          e.target.value = '';
        }}
      />
      <View style={styles.row}>
        <Button
          title={value ? t('queue.coverChange') : t('queue.coverAdd')}
          variant="secondary"
          onPress={() => inputRef.current?.click()}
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
  image: { width: '100%', height: '100%' },
  row: { flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' },
  error: { color: '#b91c1c' },
});
