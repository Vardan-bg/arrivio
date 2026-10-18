import { View, TextInput, StyleSheet } from 'react-native';
import { Button } from './button';
import { ThemedText } from './themed-text';
import { useTheme } from '@/hooks/use-theme';
import {
  operationsEntryCandidates,
  type OperationsTimeEntry,
  type OperationsTimeline,
} from '@/lib/operations';

export function OperationsTimeField({
  label,
  entry,
  onChange,
  model,
}: {
  label: string;
  entry: OperationsTimeEntry;
  onChange: (entry: OperationsTimeEntry) => void;
  model: OperationsTimeline;
}) {
  const theme = useTheme(),
    candidates = operationsEntryCandidates(entry.text, model);
  return (
    <View style={{ gap: 4 }}>
      <ThemedText type="small">{label}</ThemedText>
      <TextInput
        accessibilityLabel={label}
        value={entry.text}
        placeholder="HH:mm"
        maxLength={5}
        autoCorrect={false}
        onChangeText={(text) => onChange({ text, occurrence: 0 })}
        style={[styles.input, { color: theme.text, borderColor: theme.buttonBorder }]}
      />
      {candidates.length > 1 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {candidates.map((at, occurrence) => (
            <Button
              key={at}
              variant="secondary"
              title={new Intl.DateTimeFormat(undefined, {
                timeZone: model.timezone,
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                timeZoneName: 'shortOffset',
              }).format(at)}
              accessibilityRole="button"
              accessibilityState={{ selected: entry.occurrence === occurrence }}
              aria-selected={entry.occurrence === occurrence}
              onPress={() => onChange({ ...entry, occurrence })}
            />
          ))}
        </View>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  input: { borderWidth: 1, borderRadius: 8, padding: 10, width: 88, minHeight: 42 },
});
