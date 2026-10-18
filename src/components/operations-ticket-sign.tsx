import { View } from 'react-native';
import { ThemedText } from './themed-text';

/** Assignment colors are fixed hex values. Pick readable ink for every direction,
 * independent of the page theme (orange signs need different ink from blue). */
export function ticketSignInk(color: string) {
  const rgb = [1, 3, 5].map((offset) => parseInt(color.slice(offset, offset + 2), 16) / 255);
  const [r, g, b] = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? '#000000' : '#ffffff';
}
export function OperationsTicketSign({ number, color }: { number: string | null; color: string }) {
  return (
    <View
      testID={`operations-ticket-sign-${number ?? 'unknown'}`}
      style={{
        backgroundColor: color,
        borderColor: color,
        borderWidth: 1,
        borderRadius: 4,
        paddingHorizontal: 6,
        paddingVertical: 2,
      }}
    >
      <ThemedText
        style={{
          color: ticketSignInk(color),
          fontSize: 12,
          lineHeight: 16,
          fontWeight: '700',
        }}
      >
        {number ?? '—'}
      </ThemedText>
    </View>
  );
}
