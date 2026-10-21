import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ThemedText } from './themed-text';
import { useTheme } from '@/hooks/use-theme';
import { Spacing } from '@/constants/theme';

/** Queue policy only; printer hardware is configured on the monitor machine. */
export function QueueAutoPrintingSetting({
  enabled,
  onChange,
  disabled = false,
  printerUrl,
}: {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
  disabled?: boolean;
  printerUrl?: string;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <View style={{ gap: Spacing.two }}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={t('queue.printing.autoPrint')}
        accessibilityState={{ checked: enabled, disabled }}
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
          <ThemedText>{t('queue.printing.autoPrint')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('queue.printing.monitorAutoHint')}
          </ThemedText>
        </View>
      </Pressable>
      {enabled && (
        <View style={{ gap: Spacing.one }}>
          <ThemedText type="small" themeColor="textSecondary">
            {t('queue.printing.monitorSetupHint')}
          </ThemedText>
          {printerUrl ? (
            <ThemedText type="small" selectable>
              {printerUrl}
            </ThemedText>
          ) : null}
        </View>
      )}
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
