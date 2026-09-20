import { useState } from 'react';
import DateTimePicker, {
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

type Props = {
  value: string;
  onChange: (dateString: string) => void;
};

function toDate(val: string): Date {
  const d = new Date(val);
  return isNaN(d.getTime()) ? new Date() : d;
}

function toStr(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function DateInput({ value, onChange }: Props) {
  const [show, setShow] = useState(false);

  function handleChange(_: DateTimePickerEvent, selected?: Date) {
    setShow(false);
    if (selected) onChange(toStr(selected));
  }

  return (
    <>
      <Pressable style={styles.button} onPress={() => setShow(true)}>
        <ThemedText>{value || 'YYYY-MM-DD'}</ThemedText>
      </Pressable>
      {show && (
        <DateTimePicker
          value={toDate(value)}
          mode="date"
          display="default"
          onChange={handleChange}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.45)',
    borderRadius: 8,
    padding: Spacing.two,
  },
});
