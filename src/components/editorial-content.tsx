import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { EntityCover } from './entity-cover';
import { ThemedText } from './themed-text';
import {
  EDITORIAL_AUTHOR,
  EDITORIAL_FIELDS,
  editorialText,
  type EditorialEvent,
} from '@/lib/editorial';
import { Spacing } from '@/constants/theme';

export function editorialCoverCategory(category: string): string {
  return (
    (
      {
        conference: 'business',
        exhibition: 'entertainment',
        festival: 'community',
        concert: 'entertainment',
        workshop: 'education',
        culture: 'entertainment',
        sport: 'sports',
      } as Record<string, string>
    )[category] ?? 'other'
  );
}
export function EditorialContent({ event, locale }: { event: EditorialEvent; locale: string }) {
  const { t } = useTranslation();
  const text = editorialText(event, locale);
  const fields = EDITORIAL_FIELDS.filter((key) => Boolean(text[key]));
  return (
    <View style={{ gap: Spacing.two }}>
      <ThemedText type="small" themeColor="textSecondary">
        {t('editorial.byline', { name: EDITORIAL_AUTHOR })}
      </ThemedText>
      <EntityCover
        category={editorialCoverCategory(event.category)}
        size="lg"
        style={{ height: 180, borderRadius: Spacing.three }}
      />
      <ThemedText>{text.sentences.join(' ')}</ThemedText>
      {fields.length ? (
        <ThemedText>
          <ThemedText type="smallBold">
            {t('editorial.perspective', { name: EDITORIAL_AUTHOR })}.{' '}
          </ThemedText>
          {fields.map((key) => {
            const value = key === 'importance' ? t(`editorial.importance.${text[key]}`) : text[key];
            return (
              <ThemedText key={key}>
                <ThemedText type="smallBold">{t(`editorial.fields.${key}`)}: </ThemedText>
                {value}
                {/[.!?։。！？]$/.test(value ?? '') ? ' ' : '. '}
              </ThemedText>
            );
          })}
        </ThemedText>
      ) : null}
    </View>
  );
}
