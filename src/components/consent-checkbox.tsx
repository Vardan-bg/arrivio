import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { Check } from 'lucide-react-native';

import { PublicLink } from '@/components/public-link';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { lhref } from '@/lib/i18n/href';

/**
 * Explicit, versioned registration consent. The backend refuses a signup
 * without `acceptedTerms` and the current policy versions, so this is a real
 * gate rather than decoration.
 */
export function ConsentCheckbox({
  value,
  onChange,
  disabled,
  locale,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  /** URL locale for prerendered pages; the module mirror would pin `/en`. */
  locale?: string;
}) {
  const { t } = useTranslation();
  const theme = useTheme();

  const link = (path: string, label: string) => (
    <PublicLink href={lhref(path, locale)} label={label}>
      <ThemedText type="linkPrimary" style={styles.inlineLink}>
        {label}
      </ThemedText>
    </PublicLink>
  );

  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: value, disabled }}
        accessibilityLabel={t('auth.termsAgree')}
        disabled={disabled}
        onPress={() => onChange(!value)}
        style={[
          styles.checkbox,
          {
            borderColor: value ? theme.primary : theme.buttonBorder,
            backgroundColor: value ? theme.primary : 'transparent',
            opacity: disabled ? 0.5 : 1,
          },
        ]}
      >
        {value ? <Check size={13} color={theme.textOnPrimary} /> : null}
      </Pressable>
      <View style={styles.text}>
        <ThemedText type="small">{t('auth.termsAgree')}</ThemedText>
        <View style={styles.links}>
          {link('/legal/terms', t('auth.termsLink'))}
          <ThemedText type="small" themeColor="textSecondary">
            {' · '}
          </ThemedText>
          {link('/legal/privacy', t('auth.privacyLink'))}
          <ThemedText type="small" themeColor="textSecondary">
            {' · '}
          </ThemedText>
          {link('/legal/registration', t('auth.registrationLink'))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-start' },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  text: { flex: 1, gap: Spacing.one },
  links: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  inlineLink: { lineHeight: 20 },
});
