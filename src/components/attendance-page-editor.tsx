import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  AttendancePageRenderer,
  type AttendancePageContext,
} from '@/components/attendance-page-renderer';
import { Button } from '@/components/button';
import { PageBlockDrag } from '@/components/page-block-drag';
import { PickerModal } from '@/components/picker-modal';
import { DEFAULT_LANGUAGES, type Language } from '@/lib/i18n/languages';
import { ThemedText } from '@/components/themed-text';
import { useAttendancePageDraft } from '@/hooks/use-attendance-page-draft';
import { useTheme } from '@/hooks/use-theme';
import {
  attendancePageMaxWidth,
  PAGE_MAX_WIDTHS,
  setPageBlockLine,
} from '@/lib/attendance-page-layout';
import { defaultAttendancePage, movePageBlock, type PageBlock } from '@/lib/attendance-page';

export function AttendancePageEditor({
  queueId,
  locale,
  sourceLocale,
  context,
  onEditEvent,
  onOpenPublic,
  onPreviewLocaleChange,
  languages = DEFAULT_LANGUAGES,
}: {
  queueId: string;
  locale: string;
  sourceLocale: string;
  context: AttendancePageContext;
  onEditEvent: () => void;
  onOpenPublic?: () => void;
  onPreviewLocaleChange?: (locale: string) => void;
  languages?: Language[];
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const draft = useAttendancePageDraft(queueId);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<'desktop' | 'tablet' | 'phone'>('desktop');
  const [editLocale, setEditLocale] = useState(locale);
  function chooseLocale(language: string) {
    setEditLocale(language);
    onPreviewLocaleChange?.(language);
  }
  const document = draft.document;
  const block = document?.blocks.find((item) => item.id === selected);
  const compactButton = { fontSize: 13, lineHeight: 18 };
  const label = (type: string) => t(`attendancePage.blocks.${type}`);
  const field = (name: string) => t(`attendancePage.fields.${name}`);
  function updateBlock(changes: Partial<PageBlock>) {
    if (!block || !document) return;
    draft.change({
      ...document,
      blocks: document.blocks.map((item) =>
        item.id === block.id ? { ...item, ...changes } : item,
      ),
    });
  }
  if (!document)
    return (
      <View style={styles.panel}>
        <ThemedText>{t(draft.status === 'error' ? 'common.error' : 'common.loading')}</ThemedText>
        {draft.status === 'error' && (
          <Button title={t('common.retry')} onPress={() => void draft.reload()} />
        )}
      </View>
    );
  return (
    <View testID="attendance-page-editor" style={styles.root}>
      <View style={styles.toolbar}>
        <View style={styles.grow}>
          <ThemedText style={styles.title}>{t('attendancePage.title')}</ThemedText>
          <ThemedText accessibilityLiveRegion="polite" type="small">
            {t(`attendancePage.status.${draft.status}`)}
          </ThemedText>
          <ThemedText type="small">
            {draft.publishedRevision
              ? t('attendancePage.publishedRevision', { revision: draft.publishedRevision })
              : t('attendancePage.notPublished')}
          </ThemedText>
        </View>
        <Button
          title={t('attendancePage.undo')}
          variant="secondary"
          disabled={!draft.undoCount || draft.busy}
          onPress={draft.undo}
        />
        <Button
          title={t('attendancePage.redo')}
          variant="secondary"
          disabled={!draft.redoCount || draft.busy}
          onPress={draft.redo}
        />
        <Button
          title={t('common.save')}
          variant="secondary"
          disabled={draft.busy || draft.status === 'conflict'}
          onPress={() => void draft.save().catch(() => undefined)}
        />
        <Button
          title={t('attendancePage.publish')}
          loading={draft.busy}
          disabled={draft.status === 'conflict'}
          onPress={() => void draft.publish()}
        />
        {onOpenPublic && (
          <Button
            title={t('attendancePage.openPublic')}
            variant="secondary"
            onPress={onOpenPublic}
          />
        )}
      </View>
      {(draft.status === 'conflict' || draft.status === 'error') && (
        <View style={[styles.panel, { borderColor: theme.danger }]}>
          <ThemedText>
            {t(
              draft.status === 'conflict' ? 'attendancePage.conflict' : 'attendancePage.saveError',
            )}
          </ThemedText>
          <Button
            title={t('attendancePage.reload')}
            variant="secondary"
            onPress={() => void draft.reload()}
            disabled={draft.busy}
          />
        </View>
      )}
      <ThemedText type="small">{t('attendancePage.hint')}</ThemedText>
      {draft.publishedRevision !== null && (
        <ThemedText type="small">{t('attendancePage.websiteHint')}</ThemedText>
      )}
      <View style={styles.columns}>
        <View style={[styles.controls, { borderColor: theme.border }]}>
          <ThemedText type="smallBold">{t('attendancePage.templates')}</ThemedText>
          <View style={styles.row}>
            {(['workshop', 'meetup', 'class'] as const).map((template) => (
              <Button
                key={template}
                title={t(`attendancePage.templatesList.${template}`)}
                textStyle={compactButton}
                variant="secondary"
                disabled={draft.busy}
                onPress={() => {
                  draft.change(defaultAttendancePage(template, sourceLocale));
                  setSelected(null);
                }}
              />
            ))}
          </View>
          <ThemedText type="smallBold">{t('attendancePage.blocksTitle')}</ThemedText>
          <ThemedText type="small">{t('attendancePage.moveHint')}</ThemedText>
          {document.blocks.map((item, index) => (
            <PageBlockDrag
              key={item.id}
              id={item.id}
              index={index}
              disabled={draft.busy}
              onMove={(id, to) => draft.change(movePageBlock(document, id, to))}
            >
              <View
                style={[
                  styles.blockRow,
                  {
                    borderColor: theme.border,
                    backgroundColor:
                      item.id === selected ? theme.backgroundSelected : theme.background,
                  },
                ]}
              >
                <Button
                  title={`${index + 1}. ${label(item.type)}${item.hidden ? ` · ${t('attendancePage.hidden')}` : ''}`}
                  variant="ghost"
                  textStyle={compactButton}
                  style={styles.grow}
                  onPress={() => setSelected(item.id)}
                  accessibilityLabel={`${t('attendancePage.editBlock')} ${label(item.type)}`}
                />
                <Button
                  title="↑"
                  accessibilityLabel={`${t('attendancePage.moveUp')} ${label(item.type)}`}
                  textStyle={compactButton}
                  variant="secondary"
                  disabled={index === 0 || draft.busy}
                  onPress={() => draft.change(movePageBlock(document, item.id, index - 1))}
                />
                <Button
                  title="↓"
                  accessibilityLabel={`${t('attendancePage.moveDown')} ${label(item.type)}`}
                  textStyle={compactButton}
                  variant="secondary"
                  disabled={index === document.blocks.length - 1 || draft.busy}
                  onPress={() => draft.change(movePageBlock(document, item.id, index + 1))}
                />
              </View>
            </PageBlockDrag>
          ))}
          {!!block && (
            <View testID="block-inspector" style={[styles.panel, { borderColor: theme.border }]}>
              <ThemedText style={styles.heading}>{label(block.type)}</ThemedText>
              <ThemedText type="small">{t('attendancePage.lineLayout')}</ThemedText>
              <View style={styles.row}>
                {(['full', 'start', 'share'] as const).map((mode) => (
                  <Button
                    key={mode}
                    title={t(`attendancePage.lines.${mode}`)}
                    textStyle={compactButton}
                    variant={
                      (
                        mode === 'full'
                          ? block.width === 'full'
                          : mode === 'start'
                            ? block.width === 'shared' && block.newLine
                            : block.width !== 'full' && !block.newLine
                      )
                        ? 'primary'
                        : 'secondary'
                    }
                    disabled={
                      draft.busy ||
                      (mode === 'share' &&
                        !document.blocks
                          .slice(0, document.blocks.indexOf(block))
                          .some((item) => !item.hidden))
                    }
                    onPress={() => draft.change(setPageBlockLine(document, block.id, mode))}
                  />
                ))}
              </View>
              {block.width !== 'full' && (
                <>
                  <ThemedText type="small">{t('attendancePage.widthShare')}</ThemedText>
                  <View style={styles.row}>
                    {[1, 2, 3].map((weight) => (
                      <Button
                        key={weight}
                        title={t(`attendancePage.weights.${weight}`)}
                        textStyle={compactButton}
                        variant={(block.weight ?? 1) === weight ? 'primary' : 'secondary'}
                        disabled={draft.busy}
                        onPress={() => updateBlock({ width: 'shared', weight })}
                      />
                    ))}
                  </View>
                </>
              )}
              <ThemedText type="small">{t('attendancePage.responsiveHint')}</ThemedText>
              <ThemedText type="small">{t('attendancePage.size')}</ThemedText>
              <View style={styles.row}>
                {(['compact', 'normal', 'large'] as const).map((size) => (
                  <Button
                    key={size}
                    title={t(`attendancePage.${size}`)}
                    textStyle={compactButton}
                    variant={block.size === size ? 'primary' : 'secondary'}
                    disabled={draft.busy}
                    onPress={() => updateBlock({ size })}
                  />
                ))}
              </View>
              {Object.keys(block.bindings).length > 0 && (
                <>
                  <ThemedText type="smallBold">{t('attendancePage.linkedFields')}</ThemedText>
                  {Object.entries(block.bindings).map(([slot, binding]) => (
                    <ThemedText key={slot} type="small">
                      {field(binding)}
                    </ThemedText>
                  ))}
                  <Button
                    title={t('attendancePage.editEvent')}
                    variant="secondary"
                    textStyle={compactButton}
                    onPress={onEditEvent}
                  />
                </>
              )}
              {!['title', 'event-details', 'rsvp'].includes(block.type) && (
                <View style={styles.row}>
                  <Button
                    title={t(block.hidden ? 'attendancePage.show' : 'attendancePage.hide')}
                    variant="secondary"
                    textStyle={compactButton}
                    disabled={draft.busy}
                    onPress={() => updateBlock({ hidden: !block.hidden })}
                  />
                </View>
              )}
            </View>
          )}
          <ThemedText type="smallBold">{t('attendancePage.palette')}</ThemedText>
          <View style={styles.row}>
            {(['system', 'ocean', 'forest', 'sunset'] as const).map((palette) => (
              <Button
                key={palette}
                title={t(`attendancePage.palettes.${palette}`)}
                textStyle={compactButton}
                variant={document.theme.palette === palette ? 'primary' : 'secondary'}
                onPress={() => draft.change({ ...document, theme: { ...document.theme, palette } })}
                disabled={draft.busy}
              />
            ))}
          </View>
          <ThemedText type="smallBold">{t('attendancePage.spacing')}</ThemedText>
          <View style={styles.row}>
            {(['compact', 'normal', 'airy'] as const).map((spacing) => (
              <Button
                key={spacing}
                title={t(`attendancePage.${spacing}`)}
                textStyle={compactButton}
                variant={document.theme.spacing === spacing ? 'primary' : 'secondary'}
                onPress={() => draft.change({ ...document, theme: { ...document.theme, spacing } })}
                disabled={draft.busy}
              />
            ))}
          </View>
          {!!draft.history.length && (
            <>
              <ThemedText type="smallBold">{t('attendancePage.history')}</ThemedText>
              {draft.history.map((item) => (
                <Button
                  key={item.id}
                  title={t('attendancePage.restoreRevision', { revision: item.revision })}
                  variant="secondary"
                  textStyle={compactButton}
                  disabled={draft.busy || draft.status === 'conflict'}
                  onPress={() => void draft.restore(item.id)}
                />
              ))}
            </>
          )}
        </View>
        <View style={styles.previewColumn}>
          <ThemedText type="smallBold">{t('attendancePage.maxWidth')}</ThemedText>
          <View style={styles.row}>
            {PAGE_MAX_WIDTHS.map((maxWidth) => (
              <Button
                key={maxWidth}
                title={`${maxWidth} px`}
                textStyle={compactButton}
                variant={attendancePageMaxWidth(document) === maxWidth ? 'primary' : 'secondary'}
                disabled={draft.busy}
                onPress={() =>
                  draft.change({ ...document, theme: { ...document.theme, maxWidth } })
                }
              />
            ))}
          </View>
          <ThemedText type="small">{t('attendancePage.maxWidthHint')}</ThemedText>
          <View style={styles.row}>
            <ThemedText style={styles.heading}>{t('attendancePage.preview')}</ThemedText>
            {(['desktop', 'tablet', 'phone'] as const).map((device) => (
              <Button
                key={device}
                title={t(`attendancePage.${device}`)}
                textStyle={compactButton}
                variant={preview === device ? 'primary' : 'secondary'}
                onPress={() => setPreview(device)}
              />
            ))}
          </View>
          <PickerModal
            value={editLocale}
            options={languages.map((language) => ({
              value: language.code,
              label: language.nativeName,
            }))}
            onSelect={chooseLocale}
          />
          <ScrollView horizontal contentContainerStyle={styles.previewScroll}>
            <View
              style={[
                styles.preview,
                {
                  width:
                    preview === 'phone'
                      ? 350
                      : preview === 'tablet'
                        ? 800
                        : attendancePageMaxWidth(document) + 32,
                  backgroundColor: theme.backgroundElement,
                  borderColor: theme.border,
                },
              ]}
            >
              <AttendancePageRenderer
                document={document}
                context={context}
                locale={editLocale}
                forceSingleColumn={preview === 'phone'}
                rsvpSlot={
                  <View style={styles.panel}>
                    <ThemedText style={styles.heading}>{t('attendance.rsvpTitle')}</ThemedText>
                    <ThemedText type="small">{t('attendancePage.registrationHint')}</ThemedText>
                    <Button title={t('attendance.rsvpButton')} disabled />
                  </View>
                }
              />
            </View>
          </ScrollView>
        </View>
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  root: { gap: 16, padding: 16, width: '100%', maxWidth: 1400, alignSelf: 'center' },
  title: { fontSize: 28, lineHeight: 36, fontWeight: '700' },
  heading: { fontSize: 20, lineHeight: 28, fontWeight: '700' },
  toolbar: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  grow: { flexGrow: 1, flexShrink: 1 },
  columns: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 20 },
  controls: {
    width: 360,
    maxWidth: '100%',
    gap: 12,
    padding: 12,
    borderWidth: 1,
    borderRadius: 16,
  },
  panel: { gap: 8, padding: 12, borderWidth: 1, borderRadius: 12 },
  blockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    padding: 4,
    borderWidth: 1,
    borderRadius: 8,
  },
  previewColumn: { flex: 1, minWidth: 280, maxWidth: '100%', gap: 12 },
  previewScroll: { flexGrow: 1 },
  preview: { padding: 16, borderWidth: 1, borderRadius: 20 },
});
