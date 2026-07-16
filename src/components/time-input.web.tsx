import type { ChangeEvent } from 'react';
import { StyleSheet } from 'react-native';

type Props = {
  value: string;
  onChange: (time: string) => void;
};

export function TimeInput({ value, onChange }: Props) {
  function handleChange(e: ChangeEvent<HTMLInputElement>) {
    onChange(e.target.value);
  }

  return (
    <input
      type="time"
      value={value}
      onChange={handleChange}
      style={styles.input}
    />
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 8,
    padding: 8,
    fontSize: 16,
    width: 80,
  },
});
