import { useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Clipboard from 'expo-clipboard';
import { Link2, Mail, MessageCircle, Send } from 'lucide-react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Target = { key: string; label: string; href: string; icon?: 'chat' | 'send' | 'mail' };

/**
 * Social share row. Each network opens its share-intent URL (web: a new tab;
 * native: the app or browser); "Copy link" copies the canonical URL. No SDKs,
 * no third-party scripts — just links.
 */
export function ShareRow({ url, title }: { url: string; title: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [copied, setCopied] = useState(false);
  const e = encodeURIComponent;

  const targets: Target[] = [
    { key: 'x', label: 'X', href: `https://twitter.com/intent/tweet?url=${e(url)}&text=${e(title)}` },
    {
      key: 'facebook',
      label: 'Facebook',
      href: `https://www.facebook.com/sharer/sharer.php?u=${e(url)}`,
    },
    {
      key: 'whatsapp',
      label: 'WhatsApp',
      href: `https://wa.me/?text=${e(`${title} ${url}`)}`,
      icon: 'chat',
    },
    {
      key: 'telegram',
      label: 'Telegram',
      href: `https://t.me/share/url?url=${e(url)}&text=${e(title)}`,
      icon: 'send',
    },
    {
      key: 'email',
      label: t('share.email', 'Email'),
      href: `mailto:?subject=${e(title)}&body=${e(url)}`,
      icon: 'mail',
    },
  ];

  function open(href: string) {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.open(href, '_blank', 'noopener,noreferrer');
    } else {
      void Linking.openURL(href);
    }
  }

  async function copy() {
    await Clipboard.setStringAsync(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  function icon(kind?: Target['icon']) {
    if (kind === 'chat') return <MessageCircle size={14} color={theme.text} />;
    if (kind === 'send') return <Send size={14} color={theme.text} />;
    if (kind === 'mail') return <Mail size={14} color={theme.text} />;
    return null;
  }

  return (
    <View style={[styles.card, { borderColor: theme.border }]}>
      <ThemedText type="smallBold">{t('share.title', 'Share')}</ThemedText>
      <View style={styles.row}>
        {targets.map((target) => (
          <Pressable
            key={target.key}
            accessibilityRole="link"
            onPress={() => open(target.href)}
            style={[styles.chip, { borderColor: theme.border }]}
          >
            {icon(target.icon)}
            <ThemedText type="small">{target.label}</ThemedText>
          </Pressable>
        ))}
        <Pressable
          accessibilityRole="button"
          onPress={copy}
          style={[styles.chip, { borderColor: theme.border }]}
        >
          <Link2 size={14} color={theme.text} />
          <ThemedText type="small">
            {copied ? t('share.copied', 'Copied') : t('share.copyLink', 'Copy link')}
          </ThemedText>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.two, padding: Spacing.three, borderRadius: Spacing.three, borderWidth: 1 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
});
