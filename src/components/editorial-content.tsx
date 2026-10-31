import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { EntityCover } from './entity-cover';
import { ThemedText } from './themed-text';
import {
  EDITORIAL_AUTHOR,
  editorialText,
  editorialNarrativeSentences,
  normalizeEditorialSentence,
  type EditorialEvent,
} from '@/lib/editorial';
import { Spacing } from '@/constants/theme';
import { editorialDiscoveryCategory } from '../../backend/src/shared/editorial-discovery';

export const editorialCoverCategory = editorialDiscoveryCategory;
export function EditorialContent({ event, locale }: { event: EditorialEvent; locale: string }) {
  const { t } = useTranslation();
  const text = editorialText(event, locale);
  // Opinion and recommendation continue the same paragraph, without editorial field labels.
  const prose = editorialNarrativeSentences(text, locale).join(' ');
  const proseLower = prose.toLocaleLowerCase(locale);
  const repeatsProse = (value?: string) => {
    const normalized = normalizeEditorialSentence(value ?? '').toLocaleLowerCase(locale);
    return normalized.length > 0 && proseLower.includes(normalized);
  };
  const category =
    text.category && text.category !== event.category
      ? text.category
      : t(`editorial.categories.${event.category}`);
  const topic =
    text.topic && text.topic !== event.topic
      ? text.topic
      : (event.topic?.replace(/[-_]+/g, ' ') ?? '');
  const details = [
    text.importance
      ? {
          key: 'importance',
          label: t('editorial.fields.importance'),
          value: t(`editorial.importance.${text.importance}`),
        }
      : null,
    category
      ? {
          key: 'category',
          label: t('editorial.fields.category'),
          value: category,
        }
      : null,
    topic
      ? {
          key: 'topic',
          label: t('editorial.fields.topic'),
          value: topic,
        }
      : null,
    text.highlights && !repeatsProse(text.highlights)
      ? {
          key: 'highlights',
          label: t('editorial.fields.highlights'),
          value: text.highlights,
        }
      : null,
  ].filter((detail): detail is { key: string; label: string; value: string } => Boolean(detail));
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
      <ThemedText>{prose}</ThemedText>
      {details.length ? (
        <View style={{ gap: Spacing.one }}>
          {details.map((detail) => (
            <ThemedText key={detail.key} type="small" themeColor="textSecondary">
              <ThemedText type="smallBold" themeColor="text">
                {detail.label}:{' '}
              </ThemedText>
              {detail.value}
            </ThemedText>
          ))}
        </View>
      ) : null}
    </View>
  );
}
