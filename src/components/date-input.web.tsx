import type { ChangeEvent } from 'react';
import { StyleSheet } from 'react-native';

type Props = {
  value: string;
  onChange: (dateString: string) => void;
};

export function DateInput({ value, onChange }: Props) {
  function handleChange(e: ChangeEvent<HTMLInputElement>) {
    onChange(e.target.value);
  }

  return (
    <input
      type="date"
      value={value}
      onChange={handleChange}
      style={styles.input}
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
