import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { LayoutGrid, List } from 'lucide-react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import type { RecordsView } from '@/components/record-grid';

type ViewModeToggleProps = {
  value: RecordsView;
  onChange: (value: RecordsView) => void;
};

/** Two-icon switch between the list and grid layouts of a record collection. */
export function ViewModeToggle({ value, onChange }: ViewModeToggleProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const options: { value: RecordsView; icon: typeof List; label: string }[] = [
    { value: 'list', icon: List, label: t('viewMode.list') },
    { value: 'grid', icon: LayoutGrid, label: t('viewMode.grid') },
  ];

  return (
    <View style={[styles.row, { borderColor: theme.border }]}>
      {options.map((option) => {
        const Icon = option.icon;
        const active = value === option.value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityLabel={option.label}
            accessibilityState={{ selected: active }}
            style={[styles.btn, active && { backgroundColor: theme.backgroundSelected }]}
            onPress={() => onChange(option.value)}
          >
            <Icon
              size={16}
              color={active ? theme.primary : theme.textSecondary}
              strokeWidth={2.2}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', borderWidth: 1, borderRadius: 8, overflow: 'hidden' },
  btn: {
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
