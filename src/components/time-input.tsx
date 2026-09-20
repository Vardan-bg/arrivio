import { useState } from 'react';
import DateTimePicker, {
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

type Props = {
  value: string;
  onChange: (time: string) => void;
};

function toDate(val: string): Date {
  const [h = '09', m = '00'] = val.split(':');
  const d = new Date();
  d.setHours(parseInt(h, 10), parseInt(m, 10), 0, 0);
  return d;
}

function toStr(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function TimeInput({ value, onChange }: Props) {
  const [show, setShow] = useState(false);

  function handleChange(_: DateTimePickerEvent, selected?: Date) {
    setShow(false);
    if (selected) onChange(toStr(selected));
  }

  return (
    <>
      <Pressable style={styles.button} onPress={() => setShow(true)}>
        <ThemedText>{value}</ThemedText>
      </Pressable>
      {show && (
        <DateTimePicker
          value={toDate(value)}
          mode="time"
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
    minWidth: 70,
    alignItems: 'center',
  },
});
