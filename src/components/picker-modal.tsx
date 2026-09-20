import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Option = { label: string; value: string };

type Props = {
  value: string;
  options: Option[];
  onSelect: (value: string) => void;
  placeholder?: string;
};

export function PickerModal({ value, options, onSelect, placeholder }: Props) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value);

  return (
    <>
      <Pressable
        style={[styles.trigger, { backgroundColor: theme.inputBackground, borderColor: theme.border }]}
        onPress={() => setOpen(true)}
      >
        <ThemedText>{selected?.label ?? placeholder ?? 'Select...'}</ThemedText>
        <ThemedText>▼</ThemedText>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.overlay} onPress={() => setOpen(false)}>
          <ThemedView type="backgroundElement" style={styles.sheet}>
            <FlatList
              data={options}
              keyExtractor={(item) => item.value}
              renderItem={({ item }) => (
                <Pressable
                  style={[styles.option, item.value === value && { backgroundColor: theme.backgroundSelected }]}
                  onPress={() => { onSelect(item.value); setOpen(false); }}
                >
                  <ThemedText>{item.label}</ThemedText>
                </Pressable>
              )}
            />
          </ThemedView>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: Spacing.two,
    borderRadius: 8,
    borderWidth: 1,
  },
  overlay: { flex: 1, justifyContent: 'center', padding: Spacing.four, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { maxHeight: 400, borderRadius: 12, overflow: 'hidden' },
  option: { padding: Spacing.three, borderBottomWidth: 0.5, borderBottomColor: 'rgba(128,128,128,0.45)' },
});
