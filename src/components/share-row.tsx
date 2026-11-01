import { useState } from 'react';
import { Linking, Platform, Pressable, Share, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { copyText } from '@/lib/clipboard';
import { Link2, Mail, MessageCircle, Send, Share2 } from 'lucide-react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { shareTargets, type ShareTarget } from '@/lib/share';

/**
 * Social share row. Each network opens its share-intent URL (web: a new tab;
 * native: the app or browser); "Copy link" copies the canonical URL. No SDKs,
 * no third-party scripts — just links. The intent params are built by
 * `shareTargets` (title + description per network; image via `og:image`).
 */
export function ShareRow({
  url,
  title,
  description,
}: {
  url: string;
  title: string;
  description?: string | null;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [copied, setCopied] = useState(false);

  const targets: ShareTarget[] = shareTargets({
    url,
    title,
    description,
    emailLabel: t('share.email', 'Email'),
  });

  function open(href: string) {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.open(href, '_blank', 'noopener,noreferrer');
    } else {
      void Linking.openURL(href);
    }
  }

  async function copy() {
    const ok = await copyText(url);
    if (!ok) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  /** Native OS sheet — the only path to apps without a share-URL intent. */
  async function systemShare() {
    try {
      await Share.share({
        message: description ? `${title}\n\n${description}\n\n${url}` : `${title}\n\n${url}`,
        url,
        title,
      });
    } catch {
      /* Dismissed, or the platform has no share handler. */
    }
  }

  function icon(kind?: ShareTarget['icon']) {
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
        {Platform.OS !== 'web' && (
          <Pressable
            accessibilityRole="button"
            onPress={systemShare}
            style={[styles.chip, { borderColor: theme.border }]}
          >
            <Share2 size={14} color={theme.text} />
            <ThemedText type="small">{t('share.more', 'More…')}</ThemedText>
          </Pressable>
        )}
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
