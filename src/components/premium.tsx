import type { ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useRouter } from 'expo-router';

import { ArrivioLogo } from '@/components/arrivio-logo';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Subscription / premium UI language.
 *
 * Everything a paid plan unlocks is marked with the amber `premium` accent:
 * labels about subscriber features get an amber border, and the buttons that
 * lead to a subscriber feature are amber-outlined and carry the Arrivio mark.
 * Tapping the mark opens the features info page (what user and owner plans
 * include) — so the badge always explains itself.
 */
const FEATURES_ROUTE = '/(app)/account/features';

/** Amber-outlined button with the Arrivio mark; the mark opens the info page. */
export function PremiumButton({
  title,
  onPress,
  fullWidth,
  disabled,
  loading,
  style,
}: {
  title: string;
  onPress?: () => void;
  fullWidth?: boolean;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const router = useRouter();
  const dim = disabled || loading;
  return (
    <View
      style={[
        styles.button,
        { borderColor: theme.premium, opacity: dim ? 0.5 : 1 },
        fullWidth && styles.full,
        style,
      ]}
    >
      <Pressable
        hitSlop={8}
        onPress={() => router.push(FEATURES_ROUTE as any)}
        style={styles.mark}
      >
        <ArrivioLogo size={18} color={theme.premium} />
      </Pressable>
      <Pressable onPress={onPress} disabled={dim} style={styles.body}>
        <Text style={[styles.label, { color: theme.premium }]}>
          {loading ? '…' : title}
        </Text>
      </Pressable>
    </View>
  );
}

/** A label about a subscriber feature, bordered in the premium accent. */
export function PremiumLabel({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.chip, { borderColor: theme.premium }]}>
      <ArrivioLogo size={13} color={theme.premium} />
      <ThemedText type="small" style={{ color: theme.premium }}>
        {children}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    gap: Spacing.two,
  },
  full: { alignSelf: 'stretch' },
  mark: { paddingVertical: Spacing.half },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  label: { fontWeight: '600', fontSize: 15 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: Spacing.half,
    paddingHorizontal: Spacing.two,
    alignSelf: 'flex-start',
  },
});
