import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';

import { Button } from '@/components/button';
import { PickerModal } from '@/components/picker-modal';
import { Segmented } from '@/components/segmented';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing, contentColumn } from '@/constants/theme';
import { formatDateTime } from '@/lib/datetime';
import { useLocale } from '@/contexts/locale';
import { useTheme } from '@/hooks/use-theme';
import {
  commitAttendanceImport,
  getAttendanceImportBatches,
  getAttendanceOccurrence,
  previewAttendanceImport,
  sendAttendanceImportInvitations,
  type AttendanceImportBatch,
  type AttendanceImportCounts,
  type AttendanceImportDuplicatePolicy,
  type AttendanceImportField,
  type AttendanceImportMapping,
  type AttendanceImportPreview,
  type AttendanceImportRsvpStatus,
  type AttendanceOccurrence,
} from '@/lib/api/attendance';

const FIELDS: AttendanceImportField[] = [
  'full_name',
  'first_name',
  'last_name',
  'email',
  'phone',
  'locale',
  'rsvp_status',
  'external_id',
  'note',
  'country_code',
  'city',
];

const COUNT_KEYS: (keyof AttendanceImportCounts)[] = [
  'created',
  'updated',
  'skipped',
  'invalid',
  'waitlisted',
];

type CommitResult = {
  batchId: string;
  counts: AttendanceImportCounts;
  recipients: number;
};

type InvitationResult = { queued: number; eligible: number; alreadyInvited: number };

/**
 * Owner/staff import for one attendance date. Import is a deliberate, manual
 * step: it creates guest records with delivery suppressed and sends nothing.
 * Invitations are a separate explicit action after the import commits.
 */
export function AttendanceImportScreen({ occurrenceId }: { occurrenceId: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { locale } = useLocale();
  const [occurrence, setOccurrence] = useState<AttendanceOccurrence | null>(null);
  const [csvText, setCsvText] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [mapping, setMapping] = useState<AttendanceImportMapping>({});
  const [policy, setPolicy] = useState<AttendanceImportDuplicatePolicy>('skip');
  const [defaultRsvp, setDefaultRsvp] = useState<AttendanceImportRsvpStatus>('going');
  const [preview, setPreview] = useState<AttendanceImportPreview | null>(null);
  const [result, setResult] = useState<CommitResult | null>(null);
  const [invitations, setInvitations] = useState<InvitationResult | null>(null);
  const [confirmInvite, setConfirmInvite] = useState(false);
  const [batches, setBatches] = useState<AttendanceImportBatch[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadBatches = useCallback(async () => {
    try {
      setBatches(await getAttendanceImportBatches(occurrenceId));
    } catch {
      /* History is supplementary; the import itself reports its own errors. */
    }
  }, [occurrenceId]);

  useEffect(() => {
    let active = true;
    void getAttendanceOccurrence(occurrenceId).then(
      (value) => {
        if (active) setOccurrence(value);
      },
      () => undefined,
    );
    void getAttendanceImportBatches(occurrenceId).then(
      (value) => {
        if (active) setBatches(value);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [occurrenceId]);

  function invalidate() {
    setPreview(null);
    setResult(null);
    setInvitations(null);
    setConfirmInvite(false);
    setError(null);
    setNotice(null);
  }

  function chooseFile() {
    if (Platform.OS !== 'web' || typeof document === 'undefined') {
      setNotice(t('attendance.import.nativePaste'));
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv,text/csv';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      void file.text().then((text) => {
        setCsvText(text);
        setSourceName(file.name);
        invalidate();
      });
    };
    input.click();
  }

  function setField(field: AttendanceImportField, header: string) {
    setMapping((current) => {
      const next = { ...current };
      if (header) next[field] = header;
      else delete next[field];
      return next;
    });
    invalidate();
  }

  async function handlePreview() {
    if (!csvText.trim()) {
      setError(t('attendance.import.csvRequired'));
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    setInvitations(null);
    try {
      const data = await previewAttendanceImport(occurrenceId, {
        csvText,
        sourceName: sourceName || undefined,
        mapping,
        duplicatePolicy: policy,
        defaultRsvpStatus: defaultRsvp,
      });
      setMapping(data.mapping);
      setPreview(data);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  async function handleCommit() {
    setBusy(true);
    setError(null);
    setConfirmInvite(false);
    try {
      const committed = await commitAttendanceImport(occurrenceId, {
        csvText,
        sourceName: sourceName || undefined,
        mapping,
        duplicatePolicy: policy,
        defaultRsvpStatus: defaultRsvp,
      });
      setResult(committed);
      setPreview(null);
      await loadBatches();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  async function handleInvite() {
    if (!result) return;
    if (!confirmInvite) {
      setConfirmInvite(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setInvitations(await sendAttendanceImportInvitations(result.batchId));
      setConfirmInvite(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  const headerOptions = [
    { label: t('attendance.import.notMapped'), value: '' },
    ...(preview?.headers ?? []).map((header) => ({ label: header, value: header })),
  ];

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: t('attendance.import.title') }} />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <ThemedText type="title">{t('attendance.import.title')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('attendance.import.intro')}
        </ThemedText>
        {occurrence && (
          <ThemedText type="small">
            {occurrence.queueName} · {formatDateTime(occurrence.startsAt, locale)}
          </ThemedText>
        )}
        {error && <ThemedText style={{ color: theme.danger }}>{error}</ThemedText>}
        {notice && (
          <ThemedText type="small" themeColor="textSecondary">
            {notice}
          </ThemedText>
        )}

        <ThemedView style={[styles.section, { borderColor: theme.border }]}>
          <ThemedText type="smallBold">{t('attendance.import.pasteLabel')}</ThemedText>
          <Button
            title={t('attendance.import.chooseFile')}
            variant="secondary"
            onPress={chooseFile}
          />
          {sourceName ? (
            <ThemedText type="small" themeColor="textSecondary">
              {sourceName}
            </ThemedText>
          ) : null}
          <ThemedInput
            value={csvText}
            onChangeText={(text) => {
              setCsvText(text);
              invalidate();
            }}
            placeholder={t('attendance.import.pastePlaceholder')}
            multiline
            numberOfLines={8}
            style={styles.csvInput}
          />
          <ThemedText type="small" themeColor="textSecondary">
            {t('attendance.import.limits')}
          </ThemedText>
          <ThemedText type="smallBold">{t('attendance.import.rulesTitle')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('attendance.import.duplicatePolicy')}
          </ThemedText>
          <Segmented
            options={[
              { value: 'skip', label: t('attendance.import.duplicateSkip') },
              { value: 'update', label: t('attendance.import.duplicateUpdate') },
            ]}
            value={policy}
            onChange={(value) => {
              setPolicy(value);
              invalidate();
            }}
          />
          {policy === 'update' && (
            <ThemedText type="small" themeColor="textSecondary">
              {t('attendance.import.duplicateUpdateHelp')}
            </ThemedText>
          )}
          <ThemedText type="small" themeColor="textSecondary">
            {t('attendance.import.defaultRsvp')}
          </ThemedText>
          <Segmented
            options={[
              { value: 'going', label: t('attendance.import.rsvpGoing') },
              { value: 'maybe', label: t('attendance.import.rsvpMaybe') },
              { value: 'waitlisted', label: t('attendance.import.rsvpWaitlisted') },
            ]}
            value={defaultRsvp}
            onChange={(value) => {
              setDefaultRsvp(value);
              invalidate();
            }}
          />
          <Button
            title={busy ? t('attendance.import.previewing') : t('attendance.import.preview')}
            loading={busy}
            disabled={busy || !csvText.trim()}
            onPress={handlePreview}
          />
          {preview && (
            <ThemedText type="small" themeColor="textSecondary">
              {preview.capacity === null
                ? t('attendance.import.capacityUnlimited', {
                    going: preview.goingCount,
                    projected: preview.projectedGoingCount,
                  })
                : t('attendance.import.capacityLine', {
                    capacity: preview.capacity,
                    going: preview.goingCount,
                    projected: preview.projectedGoingCount,
                  })}
            </ThemedText>
          )}
        </ThemedView>

        {preview && (
          <>
            <ThemedView style={[styles.section, { borderColor: theme.border }]}>
              <ThemedText type="subtitle">{t('attendance.import.mappingTitle')}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t('attendance.import.mappingHelp')}
              </ThemedText>
              {FIELDS.map((field) => (
                <View key={field} style={styles.fieldRow}>
                  <ThemedText type="small">{t(`attendance.import.fields.${field}`)}</ThemedText>
                  <PickerModal
                    value={mapping[field] ?? ''}
                    options={headerOptions}
                    onSelect={(header) => setField(field, header)}
                    placeholder={t('attendance.import.notMapped')}
                  />
                </View>
              ))}
            </ThemedView>

            <ThemedView style={[styles.section, { borderColor: theme.border }]}>
              <ThemedText type="subtitle">{t('attendance.import.resultsTitle')}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t('attendance.import.totalRows', { count: preview.counts.total })}
              </ThemedText>
              <View style={styles.statsRow}>
                {COUNT_KEYS.map((key) => (
                  <View
                    key={key}
                    style={[styles.statCard, { borderColor: theme.border }]}
                  >
                    <ThemedText type="subtitle">{preview.counts[key]}</ThemedText>
                    <ThemedText type="small">{t(`attendance.import.counters.${key}`)}</ThemedText>
                  </View>
                ))}
              </View>
              {preview.warnings.length > 0 && (
                <View style={styles.warnings}>
                  <ThemedText type="smallBold">{t('attendance.import.warningsTitle')}</ThemedText>
                  {preview.warnings.map((warning) => (
                    <ThemedText key={warning} type="small" themeColor="textSecondary">
                      {warning}
                    </ThemedText>
                  ))}
                </View>
              )}
              <ThemedText type="smallBold">{t('attendance.import.sampleTitle')}</ThemedText>
              {preview.sample.map((row) => (
                <View key={row.line} style={[styles.sampleRow, { borderColor: theme.border }]}>
                  <ThemedText type="small" style={styles.lineNumber}>
                    {row.line}
                  </ThemedText>
                  <View style={styles.sampleBody}>
                    <ThemedText type="smallBold">
                      {row.values.fullName ?? row.values.email ?? t('attendance.unnamedGuest')}
                    </ThemedText>
                    {(row.values.email || row.values.phone) && (
                      <ThemedText type="small" themeColor="textSecondary">
                        {[row.values.email, row.values.phone].filter(Boolean).join(' · ')}
                      </ThemedText>
                    )}
                    {row.errors.map((message) => (
                      <ThemedText key={message} type="small" style={{ color: theme.danger }}>
                        {message}
                      </ThemedText>
                    ))}
                    {row.warnings.map((message) => (
                      <ThemedText key={message} type="small" themeColor="textSecondary">
                        {message}
                      </ThemedText>
                    ))}
                  </View>
                  <ThemedText type="smallBold">
                    {t(`attendance.import.rowStatus.${row.status}`)}
                  </ThemedText>
                </View>
              ))}
              <Button
                title={busy ? t('attendance.import.committing') : t('attendance.import.commit')}
                loading={busy}
                disabled={
                  busy ||
                  preview.counts.created + preview.counts.updated === 0 ||
                  preview.counts.invalid === preview.counts.total
                }
                onPress={handleCommit}
              />
            </ThemedView>
          </>
        )}

        {result && (
          <ThemedView style={[styles.section, { borderColor: theme.border }]}>
            <ThemedText type="subtitle">{t('attendance.import.committedTitle')}</ThemedText>
            <ThemedText type="small">
              {t('attendance.import.committedSummary', {
                created: result.counts.created,
                updated: result.counts.updated,
                skipped: result.counts.skipped,
                invalid: result.counts.invalid,
                waitlisted: result.counts.waitlisted,
              })}
            </ThemedText>
            {result.recipients > 0 && !invitations && (
              <>
                <ThemedText type="smallBold">{t('attendance.import.inviteTitle')}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('attendance.import.inviteHelp')}
                </ThemedText>
                {confirmInvite ? (
                  <>
                    <ThemedText type="small">
                      {t('attendance.import.inviteConfirm', { count: result.recipients })}
                    </ThemedText>
                    <View style={styles.actionsRow}>
                      <Button
                        title={t('attendance.import.send')}
                        loading={busy}
                        disabled={busy}
                        onPress={handleInvite}
                      />
                      <Button
                        title={t('attendance.import.cancel')}
                        variant="secondary"
                        disabled={busy}
                        onPress={() => setConfirmInvite(false)}
                      />
                    </View>
                  </>
                ) : (
                  <Button
                    title={t('attendance.import.inviteButton', { count: result.recipients })}
                    variant="secondary"
                    disabled={busy}
                    onPress={handleInvite}
                  />
                )}
              </>
            )}
            {invitations && (
              <>
                <ThemedText type="small">
                  {t('attendance.import.inviteSent', { queued: invitations.queued })}
                </ThemedText>
                {invitations.alreadyInvited > 0 && (
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('attendance.import.inviteAlready', {
                      count: invitations.alreadyInvited,
                    })}
                  </ThemedText>
                )}
              </>
            )}
          </ThemedView>
        )}

        <ThemedView style={[styles.section, { borderColor: theme.border }]}>
          <ThemedText type="subtitle">{t('attendance.import.historyTitle')}</ThemedText>
          {batches.length === 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              {t('attendance.import.historyEmpty')}
            </ThemedText>
          ) : (
            batches.map((batch) => (
              <ThemedText key={batch.id} type="small" themeColor="textSecondary">
                {t('attendance.import.historyLine', {
                  source: batch.sourceName,
                  created: batch.counts.created,
                  skipped: batch.counts.skipped,
                  invalid: batch.counts.invalid,
                })}{' '}
                · {formatDateTime(batch.createdAt, locale)}
              </ThemedText>
            ))
          )}
        </ThemedView>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: Spacing.four, gap: Spacing.two, ...contentColumn() },
  section: {
    padding: Spacing.three,
    borderRadius: 10,
    borderWidth: 1,
    gap: Spacing.two,
    backgroundColor: 'transparent',
  },
  csvInput: { minHeight: 140, textAlignVertical: 'top' },
  fieldRow: { gap: 4 },
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  statCard: {
    flexGrow: 1,
    minWidth: 90,
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    padding: Spacing.two,
    gap: 2,
  },
  warnings: { gap: 2 },
  sampleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
    paddingVertical: Spacing.one,
    borderBottomWidth: 0.5,
  },
  lineNumber: { width: 28 },
  sampleBody: { flex: 1, gap: 2 },
  actionsRow: { flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' },
});
