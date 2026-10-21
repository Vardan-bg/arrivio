import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { MonitorTheme } from '@/lib/api/queues';

const OPTIONS: MonitorTheme[] = ['auto', 'light', 'dark'];

export function MonitorThemeSetting({
  value,
  onChange,
  disabled = false,
}: {
  value: MonitorTheme;
  onChange: (value: MonitorTheme) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <View style={styles.body}>
      <ThemedText type="small">{t('queue.monitorTheme')}</ThemedText>
      <View style={styles.row}>
        {OPTIONS.map((option) => (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityState={{ checked: value === option, disabled }}
            aria-checked={value === option}
            disabled={disabled}
            style={[styles.chip, value === option && { backgroundColor: theme.backgroundSelected }]}
            onPress={() => onChange(option)}
          >
            <ThemedText>{t(`queue.monitorThemeOption.${option}`)}</ThemedText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: Spacing.one },
  row: { flexDirection: 'row', gap: Spacing.two },
  chip: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.45)',
  },
});
