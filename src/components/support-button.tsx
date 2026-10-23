import { useState } from 'react';
import { Modal, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { MessageCircle } from 'lucide-react-native';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { useSupport } from '@/contexts/support';
import { useAuth } from '@/contexts/auth';
import { useTheme } from '@/hooks/use-theme';

export function SupportButton() {
  const { t, i18n } = useTranslation();
  const open = useSupport();
  const theme = useTheme();
  const { isLoading } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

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
          setBusy(true);
          setError(false);
          try {
            await open(i18n.resolvedLanguage ?? i18n.language);
          } catch {
            setError(true);
          } finally {
            setBusy(false);
          }
        }}
      />
      <Modal
        visible={error}
        transparent
        animationType="fade"
        onRequestClose={() => setError(false)}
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
            <Button
              title={t('support.close')}
              variant="secondary"
              onPress={() => setError(false)}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}
