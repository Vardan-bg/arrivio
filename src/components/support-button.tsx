import { useState } from 'react';
import { Modal, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { MessageCircle } from '@/components/icons';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { useSupport } from '@/contexts/support';
import { useAuth } from '@/contexts/auth';
import { useTheme } from '@/hooks/use-theme';

type SupportButtonProps = {
  /** Fired before the chat opens, so the host can reveal a peeking launcher. */
  onPressStart?: () => void;
  /** Reports whether the chat opened; a failed open may re-hide the launcher. */
  onPressDone?: (opened: boolean) => void;
};

export function SupportButton({ onPressStart, onPressDone }: SupportButtonProps = {}) {
  const { t, i18n } = useTranslation();
  const open = useSupport();
  const theme = useTheme();
  const { isLoading } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <View>
      <Button
        title=""
        accessibilityLabel={t('support.contact')}
        style={{ width: 56, height: 56, borderRadius: 28, paddingHorizontal: 0, columnGap: 0 }}
        hitSlop={8}
        icon={MessageCircle}
        variant="primary"
        disabled={isLoading}
        loading={busy}
        onPress={async () => {
          onPressStart?.();
          setBusy(true);
          setError(null);
          let opened = false;
          try {
            await open(i18n.resolvedLanguage ?? i18n.language);
            opened = true;
          } catch (cause) {
            // The localized copy is the same for every failure mode; keep the
            // machine reason (`support_build_required:expo-go`,
            // `support_build_required:no-native-module`, `support_unavailable`)
            // visible in development so a phone test is diagnosable.
            setError(__DEV__ ? ((cause as Error)?.message ?? 'support_unavailable') : '');
          } finally {
            setBusy(false);
            onPressDone?.(opened);
          }
        }}
      />
      <Modal
        visible={error !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setError(null)}
      >
        <View
          style={{
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            padding: 24,
            backgroundColor: 'rgba(0,0,0,0.4)',
          }}
        >
          <View
            style={{
              maxWidth: 360,
              padding: 24,
              gap: 16,
              borderRadius: 12,
              backgroundColor: theme.background,
            }}
          >
            <ThemedText accessibilityRole="alert">{t('support.unavailable')}</ThemedText>
            {error ? (
              <ThemedText type="small" themeColor="textSecondary">
                {error}
              </ThemedText>
            ) : null}
            <Button
              title={t('support.close')}
              variant="secondary"
              onPress={() => setError(null)}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}
