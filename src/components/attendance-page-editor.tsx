import { useRef, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  View,
  useWindowDimensions,
  type ViewStyle,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import Check from 'lucide-react-native/icons/check';
import type { AttendancePageContext } from '@/components/attendance-page-renderer';
import { AttendancePagePreview } from '@/components/attendance-page-preview';
import { AttendancePreviewViewport } from '@/components/attendance-preview-viewport';
import { Button } from '@/components/button';
import { CoverImageControls } from '@/components/cover-image-controls';
import { AttendancePageLayoutEditor } from '@/components/attendance-page-layout-editor';
import { PickerModal } from '@/components/picker-modal';
import { Pressable } from '@/components/ui/pressable';
import { DEFAULT_LANGUAGES, type Language } from '@/lib/i18n/languages';
import { ThemedText } from '@/components/themed-text';
import { useAttendancePageDraft } from '@/hooks/use-attendance-page-draft';
import { useTheme } from '@/hooks/use-theme';
import { attendancePageMaxWidth, PAGE_MAX_WIDTHS } from '@/lib/attendance-page-layout';
import {
  defaultAttendancePage,
  pageBlockAppearance,
  REGISTRATION_DISPLAY_DEFAULTS,
  REQUIRED_PAGE_BLOCK_TYPES,
  type PageBlock,
} from '@/lib/attendance-page';

export function AttendancePageEditor({
  queueId,
  locale,
  sourceLocale,
  context,
  onEditEvent,
  editEventHref,
  onOpenPublic,
  publicHref,
  onPreviewLocaleChange,
  languages = DEFAULT_LANGUAGES,
}: {
  queueId: string;
  locale: string;
  sourceLocale: string;
  context: AttendancePageContext;
  onEditEvent?: () => void;
  editEventHref?: string;
  onOpenPublic?: () => void;
  publicHref?: string;
  onPreviewLocaleChange?: (locale: string) => void;
  languages?: Language[];
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const window = useWindowDimensions();
  const draft = useAttendancePageDraft(queueId);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<'desktop' | 'tablet' | 'phone'>('desktop');
  const [editLocale, setEditLocale] = useState(locale);
  const toolsRef = useRef<ScrollView>(null);
  const inspectorTop = useRef(0);
  const revealInspector = useRef(false);
  function selectFromPreview(id: string) {
    setSelected(id);
    revealInspector.current = true;
    if (inspectorTop.current > 0) {
      toolsRef.current?.scrollTo({ y: inspectorTop.current, animated: true });
      revealInspector.current = false;
    }
  }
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
        {(publicHref || onOpenPublic) && (
          <Button
            title={t('attendancePage.openPublic')}
            variant="secondary"
            href={publicHref} onPress={onOpenPublic}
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
        <ScrollView
          ref={toolsRef}
          testID="attendance-page-tools"
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.toolsContent}
          style={[
            styles.controls,
            {
              borderColor: theme.border,
              maxHeight: window.width >= 900 ? Math.max(280, window.height - 280) : undefined,
            },
            // Keep a wheel/trackpad gesture inside the tools at either scroll boundary.
            Platform.OS === 'web' && ({ overscrollBehavior: 'contain' } as ViewStyle),
          ]}
        >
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
          <AttendancePageLayoutEditor
            document={document}
            selected={selected}
            disabled={draft.busy}
            onSelect={setSelected}
            onChange={draft.change}
          />
          {!!block && (
            <View
              testID="block-inspector"
              style={[styles.panel, { borderColor: theme.border }]}
              onLayout={(event) => {
                inspectorTop.current = event.nativeEvent.layout.y;
                if (revealInspector.current) {
                  toolsRef.current?.scrollTo({ y: inspectorTop.current, animated: true });
                  revealInspector.current = false;
                }
              }}
            >
              <ThemedText style={styles.heading}>{label(block.type)}</ThemedText>
              {block.type === 'rsvp' && (
                <>
                  <ThemedText type="smallBold">
                    {t('attendancePage.registrationDisplay.title')}
                  </ThemedText>
                  {(['showRemaining', 'showTotal'] as const).map((property) => {
                    const checked =
                      block.registration?.[property] ?? REGISTRATION_DISPLAY_DEFAULTS[property];
                    return (
                      <Pressable
                        key={property}
                        accessibilityRole="checkbox"
                        accessibilityLabel={t(`attendancePage.registrationDisplay.${property}`)}
                        accessibilityState={{ checked, disabled: draft.busy }}
                        aria-checked={checked}
                        disabled={draft.busy}
                        onPress={() =>
                          updateBlock({
                            registration: { ...block.registration, [property]: !checked },
                          })
                        }
                        style={({ pressed }) => [
                          styles.checkboxRow,
                          {
                            backgroundColor: pressed
                              ? theme.buttonPressedBackground
                              : 'transparent',
                          },
                        ]}
                      >
                        <View
                          style={{
                            width: 20,
                            height: 20,
                            borderWidth: 1,
                            borderRadius: 4,
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderColor: checked ? theme.primary : theme.buttonBorder,
                            backgroundColor: checked ? theme.primary : 'transparent',
                          }}
                        >
                          {checked && (
                            <Check
                              size={14}
                              color={theme.textOnPrimary}
                              {...(Platform.OS === 'web'
                                ? { 'aria-hidden': true as const }
                                : { accessible: false })}
                            />
                          )}
                        </View>
                        <ThemedText type="small" style={styles.grow}>
                          {t(`attendancePage.registrationDisplay.${property}`)}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </>
              )}
              <>
                <ThemedText type="smallBold">{t('attendancePage.appearance.title')}</ThemedText>
                {(['background', 'border', 'padding'] as const).map((property) => (
                  <View key={property} style={styles.switchRow}>
                    <ThemedText type="small">
                      {t(`attendancePage.appearance.${property}`)}
                    </ThemedText>
                    <Switch
                      accessibilityLabel={t(`attendancePage.appearance.${property}`)}
                      value={pageBlockAppearance(block)[property]}
                      disabled={draft.busy}
                      onValueChange={(value) =>
                        updateBlock({ appearance: { ...block.appearance, [property]: value } })
                      }
                      trackColor={{ false: theme.buttonBorder, true: theme.primary }}
                      thumbColor={theme.textOnPrimary}
                    />
                  </View>
                ))}
              </>
              {block.type === 'cover' && (
                <>
                  <Button
                    title={t('attendancePage.coverDisplay.edge')}
                    variant="secondary"
                    disabled={draft.busy}
                    onPress={() =>
                      updateBlock({
                        appearance: { ...block.appearance, padding: false, border: false },
                      })
                    }
                  />
                  <CoverImageControls
                    value={block.cover}
                    disabled={draft.busy}
                    onChange={(cover) => updateBlock({ cover })}
                  />
                </>
              )}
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
                    href={editEventHref} onPress={onEditEvent}
                  />
                </>
              )}
              {block.type === 'discovery-faq' && (
                <ThemedText type="small">{t('attendancePage.faq.requiredHint')}</ThemedText>
              )}
              {!REQUIRED_PAGE_BLOCK_TYPES.includes(block.type) && (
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
        </ScrollView>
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
          <View testID="attendance-preview-language">
            <PickerModal
              value={editLocale}
              options={languages.map((language) => ({
                value: language.code,
                label: language.nativeName,
              }))}
              onSelect={chooseLocale}
            />
          </View>
          <AttendancePreviewViewport
            width={
              preview === 'phone'
                ? 350
                : preview === 'tablet'
                  ? 800
                  : attendancePageMaxWidth(document) + 32
            }
          >
            <AttendancePagePreview
              document={document}
              context={context}
              locale={editLocale}
              forceSingleColumn={preview === 'phone'}
              selectedBlockId={selected}
              onSelectBlock={selectFromPreview}
            />
          </AttendancePreviewViewport>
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
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  grow: { flexGrow: 1, flexShrink: 1 },
  columns: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 20 },
  controls: {
    width: 360,
    maxWidth: '100%',
    flexGrow: 0,
    flexShrink: 0,
    borderWidth: 1,
    borderRadius: 16,
  },
  toolsContent: { gap: 12, padding: 12 },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    padding: 6,
    gap: 10,
    borderRadius: 8,
  },
  panel: { gap: 8, padding: 12, borderWidth: 1, borderRadius: 12 },
  previewColumn: { flex: 1, minWidth: 280, maxWidth: '100%', gap: 12 },
});
