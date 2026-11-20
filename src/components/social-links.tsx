import { createElement } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { SOCIAL_LINKS } from '@/lib/constants/social-links';

/**
 * Public social profiles in the footer. Empty env values render nothing, so a
 * deploy never publishes a placeholder or a dead account link.
 */
export function SocialLinks() {
  const { t } = useTranslation();
  const theme = useTheme();
  if (SOCIAL_LINKS.length === 0) return null;
  return (
    <View style={styles.row}>
      {SOCIAL_LINKS.map((link) => {
        const label = t(`social.${link.id}`);
        const text = (
          <ThemedText type="small" themeColor="textSecondary">
            {label}
          </ThemedText>
        );
        if (Platform.OS === 'web') {
          return createElement(
            'a',
            {
              key: link.id,
              href: link.url,
              target: '_blank',
              rel: 'noopener noreferrer',
              'aria-label': label,
              style: { textDecoration: 'none', color: 'inherit' },
            },
            text,
          );
        }
        return (
          <Pressable
            key={link.id}
            accessibilityRole="link"
            accessibilityLabel={label}
            onPress={() => void Linking.openURL(link.url)}
            style={({ pressed }) => [
              styles.link,
              pressed && { backgroundColor: theme.buttonPressedBackground },
            ]}
          >
            {text}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: Spacing.three },
  link: { paddingHorizontal: Spacing.one, borderRadius: Spacing.one },
});
