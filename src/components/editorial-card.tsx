import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { PublicLink } from './public-link';
import { EntityCover } from './entity-cover';
import { ThemedText } from './themed-text';
import { editorialCoverCategory } from './editorial-content';
import { editorialText, formatEditorialDate, type EditorialEvent } from '@/lib/editorial';
import { useTheme } from '@/hooks/use-theme';
import { Spacing } from '@/constants/theme';

export function EditorialCard({ event, locale }: { event: EditorialEvent; locale: string }) {
  const theme = useTheme();
  const { t } = useTranslation();
  const text = editorialText(event, locale);
  return (
    <PublicLink href={`/${locale}/news/${event.id}`} label={text.title}>
      <View
        style={{
          flexDirection: 'row',
          gap: Spacing.three,
          padding: Spacing.two,
          borderWidth: 1,
          borderColor: theme.border,
          borderRadius: Spacing.three,
        }}
      >
        <EntityCover
          category={editorialCoverCategory(event.category)}
          size="md"
          style={{ width: 104, height: 104, borderRadius: Spacing.two }}
        />
        <View style={{ flex: 1, gap: Spacing.half }}>
          <ThemedText type="small" themeColor="textSecondary">
            {t('editorial.badge')}
          </ThemedText>
          <ThemedText type="smallBold" numberOfLines={2}>
            {text.title}
          </ThemedText>
          <ThemedText type="small">{formatEditorialDate(event.facts.start, locale)}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {event.facts.city ??
              new Intl.DisplayNames([locale], { type: 'region' }).of(event.country_code)}
          </ThemedText>
        </View>
      </View>
    </PublicLink>
  );
}
