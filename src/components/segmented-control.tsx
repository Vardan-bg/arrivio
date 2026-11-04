import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type SegmentOption = { value: string; label: string };

type SegmentedControlProps = {
  options: SegmentOption[];
  value: string;
  onChange: (value: string) => void;
};

export function SegmentedControl({ options, value, onChange }: SegmentedControlProps) {
  const theme = useTheme();

  return (
    <View style={styles.row}>
      {options.map((option) => (
        <Pressable
          key={option.value}
          accessibilityRole="radio"
          accessibilityState={{ checked: value === option.value }}
          aria-checked={value === option.value}
          style={[
            styles.segment,
            value === option.value && { backgroundColor: theme.backgroundSelected },
          ]}
          onPress={() => onChange(option.value)}
        >
          <ThemedText type="small">{option.label}</ThemedText>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' },
  segment: { paddingVertical: Spacing.one, paddingHorizontal: Spacing.three, borderRadius: 16 },
});
