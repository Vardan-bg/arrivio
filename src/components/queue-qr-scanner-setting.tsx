import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ThemedText } from './themed-text';
import { useTheme } from '@/hooks/use-theme';
import { Spacing } from '@/constants/theme';

/** Entrance-monitor policy only; operators always retain scanning. */
export function QueueQrScannerSetting({
  enabled,
  onChange,
  disabled = false,
}: {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <View style={{ gap: Spacing.two }}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={t('queue.monitorQrScanner')}
        accessibilityState={{ checked: enabled, disabled }}
        aria-checked={enabled}
        disabled={disabled}
        onPress={() => onChange(!enabled)}
        style={styles.row}
      >
        <View
          style={[
            styles.check,
            {
              borderColor: theme.buttonBorder,
              backgroundColor: enabled ? theme.primary : 'transparent',
            },
          ]}
        >
          {enabled && (
            <ThemedText accessible={false} style={{ color: theme.textOnPrimary }}>
              ✓
            </ThemedText>
          )}
        </View>
        <View style={{ flex: 1 }}>
          <ThemedText>{t('queue.monitorQrScanner')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('queue.monitorQrScannerHint')}
          </ThemedText>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 44 },
  check: {
    width: 26,
    height: 26,
    borderRadius: 5,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
