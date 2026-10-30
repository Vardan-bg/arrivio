import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { EntityCover } from './entity-cover';
import { ThemedText } from './themed-text';
import { EDITORIAL_AUTHOR, editorialText, type EditorialEvent } from '@/lib/editorial';
import { Spacing } from '@/constants/theme';
import { editorialDiscoveryCategory } from '../../backend/src/shared/editorial-discovery';

export const editorialCoverCategory = editorialDiscoveryCategory;
export function EditorialContent({ event, locale }: { event: EditorialEvent; locale: string }) {
  const { t } = useTranslation();
  const text = editorialText(event, locale);
  // Opinion and recommendation continue the same paragraph, without editorial field labels.
  const prose = [...text.sentences, text.highlights, text.why, text.audience]
    .filter((part): part is string => Boolean(part?.trim()))
    .map((part) => {
      const sentence = part.replace(/\s+/g, ' ').trim();
      return /[.!?։。！？]$/.test(sentence) ? sentence : sentence + '.';
    })
    .join(' ');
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
    </View>
  );
}
