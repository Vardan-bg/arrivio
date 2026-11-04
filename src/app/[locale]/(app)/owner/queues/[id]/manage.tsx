import { lhref } from '@/lib/i18n/href';
import { TranslationEditor, type TranslationEditorHandle } from '@/components/translation-editor';
import { EntityTranslationsStatus } from '@/components/entity-translations-status';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import { PickerModal } from '@/components/picker-modal';
import { MonitorThemeSetting } from '@/components/monitor-theme-setting';
import { QueueAutoPrintingSetting } from '@/components/queue-auto-printing-setting';
import { QueueQrScannerSetting } from '@/components/queue-qr-scanner-setting';
import { KioskLauncherDownloads } from '@/components/kiosk-launcher-downloads';
import { readWeeklyHours, writeWeeklyHours, validCapacity, validClock } from '@/lib/queue-form';
import { QueueCoverPicker } from '@/components/queue-cover-picker';
import { QueueOccurrencesSection } from '@/components/queue-occurrences';
import { RefreshableScrollView } from '@/components/refreshable';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { TimeInput } from '@/components/time-input';
import { SlotDurationInput } from '@/components/slot-duration-input';
import { DEFAULT_SLOT_DURATION, validSlotDuration } from '@/lib/slot-duration';
import { Spacing, contentColumn } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useTheme } from '@/hooks/use-theme';
import { useRefresh } from '@/hooks/use-refresh';
import { useLocalizedEntityName } from '@/hooks/use-localized-entity-name';
import { Button } from '@/components/button';
import { DiscoverabilityLink } from '@/components/discoverability-link';
import { SOUND_NAMES, playCallSound } from '@/lib/sound';

import { PremiumButton } from '@/components/premium';
import { getQueueById, updateQueue, duplicateQueue, type MonitorTheme } from '@/lib/api/queues';
import { copyText } from '@/lib/clipboard';
import { queueShortUrl } from '@/lib/public-url';
import { getQueueAssignments, getOrgAssignments } from '@/lib/api/queue-assignments';
import { getMyOrganization } from '@/lib/api/organizations';
import { queueMutationError } from '@/lib/queue-errors';
import {
  createQueueMonitor,
  getQueueMonitorCredentials,
  changeMonitorPassword,
} from '@/lib/api/monitors';
import { QUEUE_CATEGORIES } from '@/lib/constants/categories';
import { CALENDAR_HORIZONS, type CalendarHorizon } from '@/lib/calendar-horizon';
import { getQueueModeConfig } from '@/lib/queue-modes';
import type { Organization } from '@/types/entities';
type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
type DayHours = { enabled: boolean; start: string; end: string };

const DAYS: { key: DayKey; labelKey: string }[] = [
  { key: 'mon', labelKey: 'days.mon' },
  { key: 'tue', labelKey: 'days.tue' },
  { key: 'wed', labelKey: 'days.wed' },
  { key: 'thu', labelKey: 'days.thu' },
  { key: 'fri', labelKey: 'days.fri' },
  { key: 'sat', labelKey: 'days.sat' },
  { key: 'sun', labelKey: 'days.sun' },
];

const DEFAULT_WH: Record<DayKey, DayHours> = {
  mon: { enabled: true, start: '09:00', end: '17:00' },
  tue: { enabled: true, start: '09:00', end: '17:00' },
  wed: { enabled: true, start: '09:00', end: '17:00' },
  thu: { enabled: true, start: '09:00', end: '17:00' },
  fri: { enabled: true, start: '09:00', end: '17:00' },
  sat: { enabled: false, start: '09:00', end: '13:00' },
  sun: { enabled: false, start: '10:00', end: '14:00' },
};

type CollapsibleSectionProps = {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
};

function CollapsibleSection({ title, defaultOpen = false, children }: CollapsibleSectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  const theme = useTheme();
  return (
    <ThemedView style={styles.section}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        onPress={() => setOpen(!open)}
        style={styles.sectionHeader}
      >
        <ThemedText type="subtitle">{title}</ThemedText>
        <ThemedText>{open ? '▲' : '▼'}</ThemedText>
      </Pressable>
      <ThemedView
        accessibilityElementsHidden={!open}
        importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
        style={{ display: open ? 'flex' : 'none', backgroundColor: 'transparent' }}
      >
        <ThemedView type="background" style={[styles.sectionBody, { borderColor: theme.border }]}>
          {children}
        </ThemedView>
      </ThemedView>
    </ThemedView>
  );
}

export default function QueueManageScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [originalHours, setOriginalHours] = useState<Record<string, unknown>>({});
  const [error, setError] = useState<string | null>(null);
  const trRef = useRef<TranslationEditorHandle>(null);
  const [organizationId, setOrganizationId] = useState<string | null>(null);
  const [visibility, setVisibility] = useState<string>('listed');
  const [publicCode, setPublicCode] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [myOrg, setMyOrg] = useState<Organization | null>(null);
  const [scopeBusy, setScopeBusy] = useState(false);
  const [duplicating, setDuplicating] = useState(false);

  // Queue fields
  const [name, setName] = useState('');
  // Bumped after the content editor saves, so the title re-reads its translation.
  const [contentVersion, setContentVersion] = useState(0);
  const displayName = useLocalizedEntityName('queue', id, name, contentVersion);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [capacity, setCapacity] = useState('');
  const [isPaid, setIsPaid] = useState(false);
  const [ticketPrice, setTicketPrice] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [status, setStatus] = useState<'active' | 'paused' | 'closed'>('active');
  const [category, setCategory] = useState('other');
  const [slotDuration, setSlotDuration] = useState(String(DEFAULT_SLOT_DURATION));
  const [calendarHorizon, setCalendarHorizon] = useState<CalendarHorizon>('month');
  const [mode, setMode] = useState<string>('queue');
  const modeCfg = useMemo(() => getQueueModeConfig(mode), [mode]);
  // A booking queue can only be active with a staffed service.
  const [hasStaffedService, setHasStaffedService] = useState(false);
  const [workingHours, setWorkingHours] = useState<Record<DayKey, DayHours>>(DEFAULT_WH);

  const [monitorEmail, setMonitorEmail] = useState('');
  const [monitorPassword, setMonitorPassword] = useState('');
  const [newMonPassword, setNewMonPassword] = useState('');
  const [changingMonPass, setChangingMonPass] = useState(false);
  const [creatingMonitor, setCreatingMonitor] = useState(false);
  const [showMonPassword, setShowMonPassword] = useState(false);
  const [monitorTheme, setMonitorTheme] = useState<MonitorTheme>('auto');
  const [autoPrint, setAutoPrint] = useState(false);
  const [qrScanner, setQrScanner] = useState(false);
  const [monitorSound, setMonitorSound] = useState('notification-announcement');

  function toggleDay(key: DayKey) {
    setWorkingHours((prev) => ({ ...prev, [key]: { ...prev[key], enabled: !prev[key].enabled } }));
  }

  function updateDayTime(key: DayKey, field: 'start' | 'end', val: string) {
    setWorkingHours((prev) => ({ ...prev, [key]: { ...prev[key], [field]: val } }));
  }

  const load = useCallback(async () => {
    if (!id || !user) return;
    getMyOrganization()
      .then((o) => setMyOrg(o))
      .catch(() => setMyOrg(null));
    const q = await getQueueById(id);
    if (q) {
      setName(q.name ?? '');
      setCoverUrl(q.cover_image_url ?? null);
      setOrganizationId(q.organization_id ?? null);
      setVisibility(q.visibility ?? 'listed');
      setPublicCode(q.public_code ?? null);
      setCapacity(q.capacity ? String(q.capacity) : '');
      setIsPaid(q.is_paid ?? false);
      setTicketPrice(q.ticket_price == null ? '' : String(q.ticket_price));
      setCurrency(q.currency || 'USD');
      setStatus(q.status as 'active' | 'paused' | 'closed');
      setCategory(q.category ?? 'other');
      setSlotDuration(String(q.slot_duration ?? DEFAULT_SLOT_DURATION));
      setCalendarHorizon((q.calendar_horizon as CalendarHorizon) ?? 'month');
      setMode(q.mode);
      setMonitorTheme((q as any).monitor_theme ?? 'auto');
      setAutoPrint(q.monitor_auto_print === true);
      setQrScanner(q.monitor_qr_scanner === true);
      setMonitorSound((q as any).monitor_sound ?? 'notification-announcement');

      const [local, global] = await Promise.all([
        getQueueAssignments(id!).catch(() => []),
        q.organization_id
          ? getOrgAssignments(q.organization_id).catch(() => [])
          : Promise.resolve([]),
      ]);
      setHasStaffedService([...global, ...local].some((a) => (a.operator_count ?? 0) > 0));

      const storedHours =
        q.working_hours && typeof q.working_hours === 'object' && !Array.isArray(q.working_hours)
          ? (q.working_hours as Record<string, unknown>)
          : {};
      setOriginalHours(storedHours);
      setWorkingHours(readWeeklyHours(storedHours));
    }
    if (!q) throw new Error('Queue not found');
    getQueueMonitorCredentials(id!)
      .then((creds) => {
        if (creds) {
          setMonitorEmail(creds.email);
          setMonitorPassword(creds.password ?? '');
        }
      })
      .catch(() => {});
  }, [id, user]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load()
        .catch(() => setError(t('queue.form.loadError')))
        .finally(() => setLoading(false));
    }, [load, t]),
  );

  const { refreshing, onRefresh } = useRefresh(load);

  async function handleCreateMonitor() {
    if (!id) return;
    setCreatingMonitor(true);
    try {
      const creds = await createQueueMonitor(id);
      if (creds) {
        setMonitorEmail(creds.email);
        setMonitorPassword(creds.password ?? '');
      }
    } catch {
      getQueueMonitorCredentials(id!)
        .then((c) => {
          if (c) setMonitorEmail(c.email);
        })
        .catch(() => {});
    }
    setCreatingMonitor(false);
  }

  async function handleChangeMonitorPassword() {
    if (!id || !newMonPassword || newMonPassword.length < 6) return;
    setChangingMonPass(true);
    setError(null);
    try {
      const creds = await changeMonitorPassword(id, newMonPassword);
      if (creds) {
        setMonitorPassword(creds.password ?? '');
        setNewMonPassword('');
      }
    } catch {
      setError(t('queue.monitorPasswordError'));
    } finally {
      setChangingMonPass(false);
    }
  }

  async function handleScopeChange(action: 'attach' | 'detach' | 'list') {
    if (!id) return;
    if (action === 'attach' && !myOrg) return;
    if (action === 'list' && (!organizationId || myOrg?.status !== 'confirmed')) return;
    setScopeBusy(true);
    setError(null);
    // Listed queues must belong to the confirmed account organization. Owners
    // can attach while it is pending, then list it after confirmation.
    const nextOrgId =
      action === 'attach' ? (myOrg?.id ?? null) : action === 'detach' ? null : organizationId;
    const nextVisibility =
      action === 'detach'
        ? 'unlisted'
        : action === 'list' || myOrg?.status === 'confirmed'
          ? 'listed'
          : 'unlisted';
    try {
      const updated = await updateQueue(id, {
        organization_id: nextOrgId,
        visibility: nextVisibility,
      });
      if (updated) {
        setOrganizationId(updated.organization_id ?? null);
        setVisibility(updated.visibility ?? 'unlisted');
      } else {
        setError(t('common.error'));
      }
    } catch (error) {
      setError(queueMutationError(error, t));
    } finally {
      setScopeBusy(false);
    }
  }

  async function handleCopyPublicLink() {
    if (!publicCode) return;
    const ok = await copyText(queueShortUrl(publicCode));
    if (!ok) return;
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 1500);
  }

  async function handleDuplicate() {
    if (!id) return;
    setDuplicating(true);
    setError(null);
    try {
      const clone = await duplicateQueue(id);
      // The clone is a new event: its dates are the thing to set next.
      router.push(`${lhref('')}/owner/queues/${clone.id}/manage` as any);
    } catch {
      setError(t('queue.duplicateError'));
    } finally {
      setDuplicating(false);
    }
  }

  async function handleSave() {
    if (saving) return;
    if (!id || !name.trim()) {
      setError(t('queue.errNoName'));
      return;
    }
    if (modeCfg.serviceDuration && !validSlotDuration(slotDuration)) {
      setError(t('queue.errSlotDuration'));
      return;
    }
    if (modeCfg.occurrences && !validCapacity(capacity)) {
      setError(t('queue.errCapacity'));
      return;
    }
    if (
      modeCfg.paidTickets &&
      isPaid &&
      (!Number.isFinite(Number(ticketPrice)) || Number(ticketPrice) <= 0)
    ) {
      setError(t('queue.form.invalidPrice'));
      return;
    }
    if (modeCfg.workingHours) {
      for (const day of DAYS) {
        const hours = workingHours[day.key];
        if (hours.enabled && (!validClock(hours.start) || !validClock(hours.end, true))) {
          setError(t('queue.errTimeFormat', { day: t(day.labelKey) }));
          return;
        }
      }
    }
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      // Name, description and location are owned by TranslationEditor (canonical
      // columns included); this form saves the non-text settings only.
      const queue = await updateQueue(id, {
        cover_image_url: coverUrl,
        ...(modeCfg.occurrences ? { capacity: capacity.trim() ? Number(capacity) : null } : {}),
        ...(modeCfg.paidTickets
          ? { is_paid: isPaid, ticket_price: isPaid ? Number(ticketPrice) : null, currency }
          : {}),
        status,
        category: category || 'other',
        slot_duration: modeCfg.serviceDuration && slotDuration ? parseInt(slotDuration, 10) : null,
        calendar_horizon: modeCfg.slots ? calendarHorizon : 'month',
        monitor_theme: monitorTheme,
        monitor_auto_print: autoPrint,
        monitor_qr_scanner: qrScanner,
        monitor_sound: monitorSound,
        ...(modeCfg.workingHours
          ? { working_hours: writeWeeklyHours(workingHours, originalHours) as any }
          : {}),
      });
      if (!queue) {
        setError(t('common.error'));
        return;
      }
      await trRef.current?.saveAll();
      setContentVersion((v) => v + 1);
      setSaved(true);
    } catch (error) {
      setError(queueMutationError(error, t));
    } finally {
      setSaving(false);
    }
  }

  const sections = (
    <>
      <ThemedView style={[styles.headerSection, { borderColor: theme.border }]}>
        <Button
          title={t('launch.title')}
          variant="secondary"
          onPress={() => router.push(lhref(`/owner/queues/${id}/launch`) as never)}
        />
        <Button
          title={t('launch.workplaces')}
          variant="secondary"
          onPress={() => router.push(lhref(`/owner/queues/${id}/workplaces`) as never)}
        />
        <ThemedText type="title">{displayName || t('common.loading')}</ThemedText>
        <ThemedText type="small">
          {t(`queue.modeName.${mode}`)} · {t(`queue.statusName.${status}`)}
        </ThemedText>
        <ThemedView
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: Spacing.two,
            backgroundColor: 'transparent',
          }}
        >
          <Button
            title={t('queue.manage.sectionOperators')}
            onPress={() => router.push(`${lhref('')}/owner/queues/${id}/operators` as any)}
          />
          {!modeCfg.occurrences && <DiscoverabilityLink kind="queue" id={id} />}
          {!organizationId && (
            <Button
              title={t('org.analytics')}
              variant="secondary"
              onPress={() => router.push(`${lhref('')}/owner/analytics` as any)}
            />
          )}
          {modeCfg.operationsRoom && (
            <PremiumButton
              title={t('operations.room.title')}
              onPress={() => router.push(lhref(`/owner/queues/${id}/operations`) as any)}
            />
          )}
          {modeCfg.assignments && (
            <Button
              title={t('queue.manage.sectionAssignments')}
              onPress={() => router.push(`${lhref('')}/owner/queues/${id}/assignments` as any)}
            />
          )}
          {modeCfg.pageBuilder && id && (
            <Button
              title={t('attendancePage.title')}
              variant="secondary"
              onPress={() => router.push(lhref(`/owner/queues/${id}/page`) as never)}
            />
          )}
          {modeCfg.occurrences && id && (
            <Button
              title={t('attendance.openRoster')}
              variant="secondary"
              onPress={() => router.push(`${lhref('')}/owner/queues/${id}/attendance` as any)}
            />
          )}
          {modeCfg.occurrences && id && (
            <Button
              title={duplicating ? t('common.loading') : t('queue.duplicate')}
              variant="secondary"
              disabled={duplicating}
              onPress={handleDuplicate}
            />
          )}
        </ThemedView>
        {modeCfg.occurrences && (
          <ThemedText type="small" themeColor="textSecondary">
            {t('queue.duplicateHint')}
          </ThemedText>
        )}
      </ThemedView>

      <CollapsibleSection title={t('queue.form.details')} defaultOpen>
        {/* Public editable fields are the page constructor's source of truth.
            Add their bound blocks in shared/attendance-page.ts; never add text inputs there. */}
        <TranslationEditor ref={trRef} kind="queue" id={id} includeLocation />
        <QueueCoverPicker value={coverUrl} onChange={setCoverUrl} disabled={saving} />

        <ThemedText type="smallBold">{t('queue.categoryLabel')}</ThemedText>
        <PickerModal
          value={category}
          options={QUEUE_CATEGORIES.map((cat) => ({ value: cat.value, label: t(cat.labelKey) }))}
          onSelect={setCategory}
          placeholder={t('queue.categoryLabel')}
        />
      </CollapsibleSection>

      <CollapsibleSection title={t('queue.form.availability')} defaultOpen>
        {/* Name & description are edited in the "Content language" section. */}
        {modeCfg.occurrences && (
          <>
            <ThemedText type="small">{t('queue.capacity')}</ThemedText>
            <ThemedInput
              accessibilityLabel={t('queue.capacity')}
              value={capacity}
              placeholder={t('queue.form.unlimited')}
              onChangeText={setCapacity}
              keyboardType="number-pad"
            />
          </>
        )}
        {modeCfg.paidTickets && (
          <>
            <Button
              title={t('queue.paidQueue')}
              variant="secondary"
              accessibilityRole="checkbox"
              accessibilityState={{ checked: isPaid }}
              aria-checked={isPaid}
              onPress={() => setIsPaid(!isPaid)}
            />
            {isPaid && (
              <>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('queue.form.priceHint')}
                </ThemedText>
                <ThemedInput
                  accessibilityLabel={t('queue.ticketPrice')}
                  label={t('queue.ticketPrice')}
                  value={ticketPrice}
                  onChangeText={setTicketPrice}
                  keyboardType="decimal-pad"
                />
                <PickerModal
                  value={currency}
                  options={['USD', 'EUR', 'AMD', 'GBP'].map((value) => ({ label: value, value }))}
                  onSelect={setCurrency}
                  placeholder={t('queue.currency')}
                />
              </>
            )}
          </>
        )}

        <ThemedText type="small">{t('queue.form.status')}</ThemedText>
        <ThemedView
          style={{ flexDirection: 'row', gap: Spacing.two, backgroundColor: 'transparent' }}
        >
          {(['active', 'paused', 'closed'] as const).map((s) => {
            const blocked =
              s === 'active' && modeCfg.requiresStaffedServiceToActivate && !hasStaffedService;
            return (
              <Pressable
                key={s}
                accessibilityRole="radio"
                accessibilityState={{ checked: status === s, disabled: blocked }}
                aria-checked={status === s}
                disabled={blocked}
                style={[
                  styles.chip,
                  status === s && { backgroundColor: theme.backgroundElement },
                  blocked && { opacity: 0.4 },
                ]}
                onPress={() => setStatus(s)}
              >
                <ThemedText>{t(`queue.statusName.${s}`)}</ThemedText>
              </Pressable>
            );
          })}
        </ThemedView>
        {modeCfg.requiresStaffedServiceToActivate && !hasStaffedService && (
          <ThemedText type="small" themeColor="textSecondary">
            {t('queue.activationHint')}
          </ThemedText>
        )}
      </CollapsibleSection>

      {modeCfg.occurrences && id && (
        <CollapsibleSection title={t('attendance.dates.title')} defaultOpen>
          <QueueOccurrencesSection
            queueId={id}
            capacity={capacity ? parseInt(capacity, 10) : null}
          />
        </CollapsibleSection>
      )}

      {modeCfg.workingHours && (
        <CollapsibleSection title={t('queue.workingHours')} defaultOpen>
          {modeCfg.serviceDuration && (
            <SlotDurationInput value={slotDuration} onChange={setSlotDuration} />
          )}
          {DAYS.map((d) => (
            <ThemedView key={d.key} style={styles.dayRow}>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityLabel={t(d.labelKey)}
                accessibilityState={{ checked: workingHours[d.key].enabled }}
                aria-checked={workingHours[d.key].enabled}
                style={[
                  styles.dayToggle,
                  styles.dayToggleFixed,
                  {
                    backgroundColor: workingHours[d.key].enabled
                      ? theme.background
                      : theme.backgroundElement,
                  },
                ]}
                onPress={() => toggleDay(d.key)}
              >
                <ThemedText>{t(d.labelKey)}</ThemedText>
              </Pressable>
              {workingHours[d.key].enabled && (
                <ThemedView style={[styles.timeRow, styles.timeRowFixed]}>
                  <TimeInput
                    value={workingHours[d.key].start}
                    onChange={(v) => updateDayTime(d.key, 'start', v)}
                  />
                  <ThemedText> – </ThemedText>
                  <TimeInput
                    value={workingHours[d.key].end}
                    onChange={(v) => updateDayTime(d.key, 'end', v)}
                  />
                </ThemedView>
              )}
            </ThemedView>
          ))}
        </CollapsibleSection>
      )}

      {modeCfg.slots && (
        <CollapsibleSection title={t('queue.slotConfig')}>
          {modeCfg.slots && (
            <>
              <ThemedText type="small">{t('queue.horizon.label')}</ThemedText>
              <ThemedView
                style={[styles.controlGroup, { backgroundColor: theme.backgroundSelected }]}
              >
                {CALENDAR_HORIZONS.map((h) => (
                  <Pressable
                    key={h.value}
                    style={[
                      styles.chip,
                      calendarHorizon === h.value && { backgroundColor: theme.backgroundElement },
                    ]}
                    onPress={() => setCalendarHorizon(h.value)}
                  >
                    <ThemedText>{t(h.labelKey)}</ThemedText>
                  </Pressable>
                ))}
              </ThemedView>
              <ThemedText type="small" themeColor="textSecondary">
                {t('queue.horizon.hint')}
              </ThemedText>
            </>
          )}
        </CollapsibleSection>
      )}

      <CollapsibleSection title={t('queue.scopeSection')} defaultOpen={!organizationId}>
        <ThemedText type="small" themeColor="textSecondary">
          {organizationId ? t('queue.scopeAttached') : t('queue.scopeDetached')}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {visibility === 'listed' ? t('queue.visListed') : t('queue.visUnlisted')}
        </ThemedText>
        {visibility === 'unlisted' && (
          <>
            <ThemedText type="small" themeColor="textSecondary">
              {t('queue.unlistedPublicHint')}
            </ThemedText>
            {publicCode && (
              <Button
                title={linkCopied ? t('queue.manage.linkCopied') : t('queue.copyPublicLink')}
                variant="secondary"
                onPress={handleCopyPublicLink}
              />
            )}
          </>
        )}
        {!organizationId && myOrg && (
          <Button
            title={scopeBusy ? t('common.saving') : t('queue.attachToOrg', { name: myOrg.name })}
            variant="secondary"
            disabled={scopeBusy}
            onPress={() => handleScopeChange('attach')}
          />
        )}
        {!organizationId && !myOrg && (
          <ThemedText type="small" themeColor="textSecondary">
            {t('queue.noOrgToAttach')}
          </ThemedText>
        )}
        {organizationId && visibility === 'unlisted' && myOrg?.status === 'confirmed' && (
          <Button
            title={scopeBusy ? t('common.saving') : t('queue.listInSearch')}
            variant="secondary"
            disabled={scopeBusy}
            onPress={() => handleScopeChange('list')}
          />
        )}
        {organizationId && (
          <Button
            title={scopeBusy ? t('common.saving') : t('queue.detachFromOrg')}
            variant="secondary"
            disabled={scopeBusy}
            onPress={() => handleScopeChange('detach')}
          />
        )}
      </CollapsibleSection>

      <CollapsibleSection title={t('queue.monitor')}>
        <QueueQrScannerSetting enabled={qrScanner} onChange={setQrScanner} disabled={saving} />
        <QueueAutoPrintingSetting
          enabled={autoPrint}
          onChange={setAutoPrint}
          disabled={saving}
          printerUrl={`${Platform.OS === 'web' ? window.location.origin : ''}${lhref(`/monitor/${id}/printer`)}`}
        />
        {monitorEmail ? <KioskLauncherDownloads queueId={id} /> : null}
        {monitorEmail ? (
          <ThemedView style={{ gap: Spacing.two, backgroundColor: 'transparent' }}>
            <ThemedText type="small">{t('queue.monitorHint')}</ThemedText>
            <ThemedView style={styles.credRow}>
              <ThemedText type="smallBold">{t('queue.monitorEmail')}:</ThemedText>
              <ThemedText selectable>{monitorEmail}</ThemedText>
            </ThemedView>
            {monitorPassword ? (
              <ThemedView style={styles.credRow}>
                <ThemedText type="smallBold">{t('queue.monitorPassword')}:</ThemedText>
                <ThemedText selectable>{showMonPassword ? monitorPassword : '••••••••'}</ThemedText>
                <Pressable onPress={() => setShowMonPassword(!showMonPassword)}>
                  <ThemedText>{showMonPassword ? '🙈' : '👁️'}</ThemedText>
                </Pressable>
              </ThemedView>
            ) : null}
            <ThemedText type="small">{t('queue.monitorConsoleUrl')}</ThemedText>
            <ThemedView
              style={{
                flexDirection: 'row',
                gap: Spacing.one,
                alignItems: 'center',
                backgroundColor: 'transparent',
              }}
            >
              <ThemedInput
                value={`${Platform.OS === 'web' ? window.location.origin : ''}${lhref(`/monitor/${id}/sign-in`)}`}
                editable={false}
                selectTextOnFocus
                style={{ flex: 1 }}
              />
              <Pressable
                onPress={() => {
                  const url = `${Platform.OS === 'web' ? window.location.origin : ''}${lhref(`/monitor/${id}/sign-in`)}`;
                  if (Platform.OS === 'web') window.open(url, '_blank');
                }}
              >
                <ThemedText style={{ color: theme.primary, textDecorationLine: 'underline' }}>
                  {t('queue.monitorOpen')}
                </ThemedText>
              </Pressable>
            </ThemedView>
            <ThemedText type="small">{t('queue.changePassword')}</ThemedText>
            <ThemedView style={styles.changePassRow}>
              <ThemedInput
                value={newMonPassword}
                onChangeText={setNewMonPassword}
                placeholder={t('queue.newPasswordPlaceholder')}
                secureTextEntry
                style={{ flex: 1 }}
              />
              <Button
                title={changingMonPass ? t('common.loading') : t('common.save')}
                disabled={changingMonPass || newMonPassword.length < 6}
                onPress={handleChangeMonitorPassword}
              />
            </ThemedView>
            <MonitorThemeSetting value={monitorTheme} onChange={setMonitorTheme} />
            <ThemedText type="small" style={{ marginTop: Spacing.two }}>
              {t('queue.monitorSound')}
            </ThemedText>
            <ThemedView
              style={{
                flexDirection: 'row',
                gap: Spacing.two,
                alignItems: 'center',
                backgroundColor: 'transparent',
              }}
            >
              <ThemedView style={{ flex: 1, backgroundColor: 'transparent' }}>
                <PickerModal
                  value={monitorSound}
                  options={SOUND_NAMES.map((s) => ({
                    label: t(`queue.monitorSoundOption.${s}`, s),
                    value: s,
                  }))}
                  onSelect={(value) => {
                    setMonitorSound(value);
                    playCallSound(value);
                  }}
                  placeholder={t('queue.selectSound')}
                />
              </ThemedView>
              <Pressable
                style={[
                  styles.previewBtn,
                  { backgroundColor: theme.backgroundElement, borderColor: theme.border },
                ]}
                onPress={() => playCallSound(monitorSound)}
              >
                <ThemedText>{t('queue.soundPreview')}</ThemedText>
              </Pressable>
            </ThemedView>
          </ThemedView>
        ) : (
          <ThemedView style={{ gap: Spacing.two, backgroundColor: 'transparent' }}>
            <ThemedText type="small">{t('queue.monitorPending')}</ThemedText>
            <Button
              title={creatingMonitor ? t('common.loading') : t('queue.createMonitor')}
              onPress={handleCreateMonitor}
              loading={creatingMonitor}
            />
          </ThemedView>
        )}
      </CollapsibleSection>
    </>
  );

  if (loading) {
    return (
      <SafeAreaView
        style={[styles.container, { backgroundColor: theme.backgroundElement }]}
        edges={['left', 'right', 'bottom']}
      >
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.backgroundElement }]}
      edges={['left', 'right', 'bottom']}
    >
      <Stack.Screen
        options={{
          title: t(modeCfg.occurrences ? 'queue.form.manageEvent' : 'queue.manage.title'),
        }}
      />

      <Pressable style={styles.backBtn} onPress={() => router.back()}>
        <ThemedText>{t('common.back')}</ThemedText>
      </Pressable>

      <RefreshableScrollView
        contentContainerStyle={styles.scroll}
        refreshing={refreshing}
        onRefresh={onRefresh}
      >
        <EntityTranslationsStatus entity="queue" id={id} />
        {error && <ThemedText style={{ color: 'red', textAlign: 'center' }}>{error}</ThemedText>}

        {sections}
      </RefreshableScrollView>
      <ThemedView style={[styles.saveBar, { borderColor: theme.border }]}>
        {saved && <ThemedText accessibilityRole="alert">{t('queue.form.saved')}</ThemedText>}
        {error && (
          <ThemedText accessibilityRole="alert" style={{ color: theme.danger }}>
            {error}
          </ThemedText>
        )}
        <Button
          title={saving ? t('common.saving') : t('common.save')}
          onPress={handleSave}
          loading={saving}
          fullWidth
        />
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  saveBar: { padding: Spacing.three, borderTopWidth: 1, gap: Spacing.two, ...contentColumn() },
  categoryChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.45)',
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: Spacing.three, gap: Spacing.three, ...contentColumn() },
  backBtn: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  section: { backgroundColor: 'transparent' },
  headerSection: {
    backgroundColor: 'transparent',
    borderRadius: Spacing.three,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: Spacing.three,
  },
  sectionBody: {
    padding: Spacing.three,
    gap: Spacing.two,
    borderRadius: Spacing.three,
    borderWidth: 1,
  },
  controlGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-around',
    alignItems: 'center',
    gap: Spacing.one,
    padding: Spacing.one,
    borderRadius: 10,
  },
  slotDurationGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    padding: Spacing.one,
    borderRadius: 10,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.two,
    alignItems: 'center',
    backgroundColor: 'transparent',
  },
  half: { flex: 1, backgroundColor: 'transparent' },
  dayRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    alignItems: 'center',
    paddingVertical: Spacing.one,
    backgroundColor: 'transparent',
  },
  dayToggleFixed: { width: 80 },
  timeRowFixed: { flexShrink: 1 },
  dayToggle: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.one, borderRadius: 6 },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    backgroundColor: 'transparent',
  },
  chip: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.45)',
  },
  previewBtn: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 8,
    borderWidth: 1,
  },
  credRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    alignItems: 'center',
    backgroundColor: 'transparent',
  },
  changePassRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    alignItems: 'center',
    backgroundColor: 'transparent',
  },
  stepBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: { fontSize: 20, lineHeight: 24, fontWeight: '600', textAlign: 'center' },
});
