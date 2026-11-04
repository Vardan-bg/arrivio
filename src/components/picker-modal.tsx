import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { ThemedInput } from '@/components/themed-input';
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
  searchable?: boolean;
};

export function PickerModal({ value, options, onSelect, placeholder, searchable = false }: Props) {
  const theme = useTheme();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const selected = options.find((o) => o.value === value);
  const query = search.trim().toLocaleLowerCase();
  const filtered = query
    ? options.filter((option) =>
        `${option.label} ${option.value}`.toLocaleLowerCase().includes(query),
      )
    : options;

  return (
    <>
      <Pressable
        style={[
          styles.trigger,
          { backgroundColor: theme.inputBackground, borderColor: theme.border },
        ]}
        accessibilityRole="button"
        accessibilityLabel={placeholder}
        accessibilityState={{ expanded: open }}
        onPress={() => {
          setSearch('');
          setOpen(true);
        }}
      >
        <ThemedText>{selected?.label ?? placeholder ?? 'Select...'}</ThemedText>
        <ThemedText>▼</ThemedText>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />
          <ThemedView type="backgroundElement" style={styles.sheet}>
            {placeholder && <ThemedText type="subtitle">{placeholder}</ThemedText>}
            {searchable && (
              <ThemedInput
                accessibilityLabel={t('picker.search')}
                placeholder={t('picker.search')}
                value={search}
                onChangeText={setSearch}
                autoFocus
              />
            )}
            <FlatList
              style={styles.list}
              keyboardShouldPersistTaps="handled"
              data={filtered}
              ListEmptyComponent={<ThemedText>{t('picker.noResults')}</ThemedText>}
              keyExtractor={(item) => item.value}
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: item.value === value }}
                  style={[
                    styles.option,
                    item.value === value && { backgroundColor: theme.backgroundSelected },
                  ]}
                  onPress={() => {
                    onSelect(item.value);
                    setOpen(false);
                  }}
                >
                  <ThemedText>{item.label}</ThemedText>
                </Pressable>
              )}
            />
            <Button title={t('common.cancel')} variant="secondary" onPress={() => setOpen(false)} />
          </ThemedView>
        </View>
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
  overlay: {
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.four,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  sheet: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '85%',
    alignSelf: 'center',
    padding: Spacing.three,
    gap: Spacing.two,
    borderRadius: 12,
    overflow: 'hidden',
  },
  list: { maxHeight: 320, flexGrow: 0 },
  option: {
    padding: Spacing.three,
    borderBottomWidth: 0.5,
    borderBottomColor: 'rgba(128,128,128,0.45)',
  },
});
