import type { ChangeEvent } from 'react';
import { StyleSheet } from 'react-native';

type Props = {
  value: string;
  maximumDate?: string;
  accessibilityLabel?: string;
  compact?: boolean;
  onChange: (dateString: string) => void;
};

export function DateInput({ value, onChange, maximumDate, accessibilityLabel, compact }: Props) {
  function handleChange(e: ChangeEvent<HTMLInputElement>) {
    onChange(e.target.value);
  }

  return (
    <input
      type="date"
      max={maximumDate}
      aria-label={accessibilityLabel}
      value={value}
      onChange={handleChange}
      style={{ ...styles.input, ...(compact ? { fontSize: 12, padding: 6, minWidth: 0 } : {}) }}
    />
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.45)',
    borderRadius: 8,
    padding: 8,
    fontSize: 16,
    width: '100%',
  },
});
