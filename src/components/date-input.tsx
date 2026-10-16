import { useState } from 'react';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

type Props = {
  value: string;
  maximumDate?: string;
  accessibilityLabel?: string;
  compact?: boolean;
  onChange: (dateString: string) => void;
};

function toDate(val: string): Date {
  const d = new Date(`${val}T12:00:00`);
  return isNaN(d.getTime()) ? new Date() : d;
}

function toStr(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function DateInput({ value, onChange, maximumDate, accessibilityLabel, compact }: Props) {
  const [show, setShow] = useState(false);

  function handleChange(_: DateTimePickerEvent, selected?: Date) {
    setShow(false);
    if (selected) onChange(toStr(selected));
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        style={[styles.button, compact && { padding: 6 }]}
        onPress={() => setShow(true)}
      >
        <ThemedText style={compact && { fontSize: 12 }}>{value || 'YYYY-MM-DD'}</ThemedText>
      </Pressable>
      {show && (
        <DateTimePicker
          value={toDate(value)}
          maximumDate={maximumDate ? toDate(maximumDate) : undefined}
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
