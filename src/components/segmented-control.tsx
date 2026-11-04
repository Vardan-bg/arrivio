import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type SegmentOption = { value: string; label: string };

type SegmentedControlProps = {
  options: SegmentOption[];
  value: string;
  touch?: boolean;
  onChange: (value: string) => void;
};

export function SegmentedControl({
  options,
  value,
  onChange,
  touch = false,
}: SegmentedControlProps) {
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
            touch && {
              flex: 1,
              minWidth: 130,
              minHeight: 64,
              borderRadius: 20,
              borderWidth: 1,
              borderColor: value === option.value ? theme.primary : theme.buttonBorder,
              justifyContent: 'center',
              alignItems: 'center',
              paddingHorizontal: 20,
            },
            value === option.value && { backgroundColor: theme.backgroundSelected },
          ]}
          onPress={() => onChange(option.value)}
        >
          <ThemedText
            type="small"
            style={touch ? { fontSize: 18, fontWeight: '600', textAlign: 'center' } : undefined}
          >
            {option.label}
          </ThemedText>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' },
  segment: { paddingVertical: Spacing.one, paddingHorizontal: Spacing.three, borderRadius: 16 },
});
