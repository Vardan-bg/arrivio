import { lhref } from '@/lib/i18n/href';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Building2, Link2 } from '@/components/icons';

import { DateInput } from '@/components/date-input';
import { LocationPicker } from '@/components/location-picker';
import { OccurrenceDatesEditor } from '@/components/occurrence-dates-editor';
import { PickerModal } from '@/components/picker-modal';
import { QueueAutoPrintingSetting } from '@/components/queue-auto-printing-setting';
import { QueueQrScannerSetting } from '@/components/queue-qr-scanner-setting';
import { validCapacity, validClock } from '@/lib/queue-form';
import { QueueCoverPicker } from '@/components/queue-cover-picker';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { TimeInput } from '@/components/time-input';
import { SlotDurationInput } from '@/components/slot-duration-input';
import { DEFAULT_SLOT_DURATION, validSlotDuration } from '@/lib/slot-duration';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { useLocale } from '@/contexts/locale';
import { useOptionalLocation } from '@/contexts/location';
import { RequireRole } from '@/lib/guards';
import { QUEUE_CATEGORIES } from '@/lib/constants/categories';
import { ALL_COUNTRIES } from '@/lib/constants/countries';
import { CALENDAR_HORIZONS, type CalendarHorizon } from '@/lib/calendar-horizon';
import { QUEUE_MODES, getQueueModeConfig, type QueueMode } from '@/lib/queue-modes';
import { buildOccurrenceInstant, todayString } from '@/lib/occurrence-dates';
import { translateGeoAddress } from '@/lib/geocode';
import { geocodeAddress } from '@/lib/api/geo';
import { getMyOrganization } from '@/lib/api/organizations';
import { createQueue, type CreateQueueOccurrenceInput } from '@/lib/api/queues';
import { generateCreateTranslations } from '@/lib/api/translations';
import { queueMutationError } from '@/lib/queue-errors';
import type { Organization } from '@/types/entities';
type QueueScope = 'org' | 'direct';

interface ModeOption {
  value: QueueMode;
  labelKey: string;
  descKey: string;
  disabled?: boolean;
}

// The modes the wizard offers come from the descriptor (see queue-modes.ts).
const MODES: ModeOption[] = (Object.keys(QUEUE_MODES) as QueueMode[])
  .filter((m) => QUEUE_MODES[m].selectable)
  .map((m) => ({ value: m, labelKey: QUEUE_MODES[m].labelKey, descKey: QUEUE_MODES[m].descKey }));

type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
type DayHours = { enabled: boolean; start: string; end: string };
type DateOverride = { date: string; closed: boolean; start: string; end: string };

function localDateString(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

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
  sat: { enabled: false, start: '09:00', end: '17:00' },
  sun: { enabled: false, start: '09:00', end: '17:00' },
};

function SectionCard({ title, children }: { title?: string; children: ReactNode }) {
  const theme = useTheme();
  return (
    <ThemedView type="background" style={[styles.sectionCard, { borderColor: theme.border }]}>
      {title ? (
        <ThemedText type="smallBold" style={styles.sectionCardTitle}>
          {title}
        </ThemedText>
      ) : null}
      {children}
    </ThemedView>
  );
}

export default function CreateQueueScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { user, refreshProfile } = useAuth();
  const { locale, languages } = useLocale();
  const location = useOptionalLocation()?.location;
  const { orgId } = useLocalSearchParams<{ orgId?: string }>();
  const targetLocales = languages.map((lang) => lang.code).filter((code) => code !== locale);
  // The languages list can be a bundled fallback: only pin a locale the DB knows.
  const knownLocale = languages.some((lang) => lang.code === locale) ? locale : undefined;

  // Step
  const [step, setStep] = useState(1);

  // Step 1: scope — attach to the account's organization, or direct-link only.
  const [org, setOrg] = useState<Organization | null>(null);
  const [loadingOrg, setLoadingOrg] = useState(true);
  const [scope, setScope] = useState<QueueScope>(orgId ? 'org' : 'direct');

  // Require an explicit choice before the stepper can advance.
  const [mode, setMode] = useState<QueueMode | null>(null);
  const modeCfg = getQueueModeConfig(mode);

  const [operatorChoice, setAddSelfAsOperator] = useState<boolean | null>(null);
  const addSelfAsOperator = operatorChoice ?? (scope === 'direct' || org?.status !== 'confirmed');
  const [equipmentOpen, setEquipmentOpen] = useState(false);
  const [autoPrint, setAutoPrint] = useState(false);
  const [qrScanner, setQrScanner] = useState(false);

  // Paid queue
  const [isPaid, setIsPaid] = useState(false);
  const [ticketPrice, setTicketPrice] = useState('');
  const [currency, setCurrency] = useState('USD');

  // Step 3: info
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [capacity, setCapacity] = useState('');
  const [category, setCategory] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [countryCode, setCountryCode] = useState('');
  const [postcode, setPostcode] = useState('');
  const [stateRegion, setStateRegion] = useState('');
  const [country, setCountry] = useState('');
  const [latitude, setLatitude] = useState('');
  const [locatingAddress, setLocatingAddress] = useState(false);
  const [geoError, setGeoError] = useState(false);
  const addressVersion = useRef(0);
  const [longitude, setLongitude] = useState('');

  async function handleLocationSelect(
    lat: number,
    lng: number,
    addr: {
      address: string;
      city: string;
      postcode: string;
      stateRegion: string;
      country: string;
      countryCode: string;
    },
  ) {
    addressVersion.current++;
    setGeoError(false);
    // The geocoder answers in English; derive the ISO code / country match from
    // that original result, then fill the fields in the current UI language.
    const cc = addr.countryCode || '';
    let match = cc ? ALL_COUNTRIES.find((c) => c.code === cc) : null;
    if (!match && addr.country) {
      match = ALL_COUNTRIES.find((c) => c.name.toLowerCase() === addr.country!.toLowerCase()) ?? null;
    }
    const localized = await translateGeoAddress(addr, locale);
    setLatitude(String(lat));
    setLongitude(String(lng));
    setAddress(localized.address || '');
    setPostcode(localized.postcode || '');
    setStateRegion(localized.stateRegion || '');
    setCountryCode(cc);
    setCountry(localized.country || (match ? match.name : ''));
    if (match && localized.city && match.cities.includes(localized.city)) {
      setCity(localized.city);
    } else {
      setCity(localized.city || '');
    }
  }

  const countryOptions = (() => {
    const opts = ALL_COUNTRIES.map((c) => ({ label: c.name, value: c.code }));
    if (countryCode && !opts.some((o) => o.value === countryCode)) {
      opts.push({ label: country, value: countryCode });
    }
    return opts;
  })();
  function clearCoordinates() {
    addressVersion.current++;
    setLatitude('');
    setLongitude('');
    setGeoError(false);
  }

  async function locateAddress() {
    const version = ++addressVersion.current;
    const query = [address, city, stateRegion, postcode, country].filter(Boolean).join(', ');
    setLocatingAddress(true);
    setGeoError(false);
    const result = await geocodeAddress(query);
    setLocatingAddress(false);
    if (version !== addressVersion.current) return;
    if (!result) {
      setGeoError(true);
      return;
    }
    setLatitude(String(result.latitude));
    setLongitude(String(result.longitude));
  }
  const [workingHours, setWorkingHours] = useState<Record<DayKey, DayHours>>(DEFAULT_WH);

  // Step 3b: booking slots (only for booking mode)
  const [slotDuration, setSlotDuration] = useState(String(DEFAULT_SLOT_DURATION));
  const [calendarHorizon, setCalendarHorizon] = useState<CalendarHorizon>('month');

  // Attendance: the queue is one event; the dates are its occurrences.
  const defaultAttendanceDate = new Date();
  defaultAttendanceDate.setDate(defaultAttendanceDate.getDate() + 7);
  const [attendanceDates, setAttendanceDates] = useState<string[]>([
    localDateString(defaultAttendanceDate),
  ]);
  const [attendanceStart, setAttendanceStart] = useState('10:00');
  const [attendanceEnd, setAttendanceEnd] = useState('12:00');

  // Date overrides (holidays / custom days)
  const [dateOverrides, setDateOverrides] = useState<DateOverride[]>([]);

  // General
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // "Today" is read on focus, never during render (React Compiler purity).
  const [todayDate, setTodayDate] = useState('');

  useFocusEffect(
    useCallback(() => {
      setTodayDate(todayString());
      if (!user) return;
      setLoadingOrg(true);
      getMyOrganization()
        .then((o) => {
          setOrg(o);
          // Org category is the default; the owner can still override per queue.
          if (o?.category) setCategory((prev) => prev || o.category!);
        })
        .catch(() => setOrg(null))
        .finally(() => setLoadingOrg(false));
    }, [user]),
  );

  function toggleDay(key: DayKey) {
    setWorkingHours((prev) => ({
      ...prev,
      [key]: { ...prev[key], enabled: !prev[key].enabled },
    }));
  }

  function updateDayTime(key: DayKey, field: 'start' | 'end', val: string) {
    if (!/^\d{0,2}:?\d{0,2}$/.test(val)) return;
    setWorkingHours((prev) => ({
      ...prev,
      [key]: { ...prev[key], [field]: val },
    }));
  }

  function addDateOverride() {
    setDateOverrides((prev) => [...prev, { date: '', closed: true, start: '09:00', end: '17:00' }]);
  }

  function updateDateOverride(index: number, updates: Partial<DateOverride>) {
    setDateOverrides((prev) => prev.map((o, i) => (i === index ? { ...o, ...updates } : o)));
  }

  function removeDateOverride(index: number) {
    setDateOverrides((prev) => prev.filter((_, i) => i !== index));
  }

  function buildWorkingHoursJson(): Record<string, unknown> {
    const weekly: Record<string, { start: string; end: string }> = {};
    for (const { key } of DAYS) {
      const d = workingHours[key];
      if (d.enabled && d.start && d.end) weekly[key] = { start: d.start, end: d.end };
    }
    const validOverrides = dateOverrides.filter((o) => o.date.trim());
    if (validOverrides.length === 0) return weekly;
    const overrides: Record<string, { closed?: true; start?: string; end?: string }> = {};
    for (const o of validOverrides) {
      if (o.closed) overrides[o.date] = { closed: true };
      else overrides[o.date] = { start: o.start, end: o.end };
    }
    return { ...weekly, overrides };
  }

  async function handleCreate() {
    if (loading) return;
    for (let current = 1; current <= 4; current++) {
      const stepErr = validateStep(current);
      if (stepErr) {
        setStep(current);
        setError(stepErr);
        return;
      }
    }
    if (!user) return;
    if (scope === 'org' && !org) {
      setError(t('queue.errNoOrg'));
      return;
    }
    setLoading(true);
    setError(null);
    const parsedPrice = ticketPrice ? parseFloat(ticketPrice) : null;
    let queue;
    // All dates land with the queue in the same backend transaction, so a bad
    // date can never leave a queue behind or force a second call.
    const occurrences: CreateQueueOccurrenceInput[] = [];
    if (modeCfg.occurrences) {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const capacityValue = capacity ? parseInt(capacity, 10) : null;
      for (const date of attendanceDates) {
        const startsAt = buildOccurrenceInstant(date, attendanceStart);
        const endsAt = buildOccurrenceInstant(date, attendanceEnd);
        if (!startsAt || !endsAt) {
          setError(t('queue.errEventTime'));
          setLoading(false);
          return;
        }
        occurrences.push({
          startsAt,
          endsAt,
          timezone,
          capacity: capacityValue && capacityValue > 0 ? capacityValue : null,
        });
      }
    }
    try {
      queue = await createQueue({
        organization_id: scope === 'org' ? (org?.id ?? null) : null,
        // Only a confirmed organization can list queues in search; everything
        // else (direct-link scope, unconfirmed org) stays reachable by link only.
        visibility: scope === 'org' && org?.status === 'confirmed' ? 'listed' : 'unlisted',
        name: name.trim(),
        description: description.trim() || null,
        cover_image_url: coverUrl,
        mode: mode!,
        // Booking queues start paused: they can only be activated once a service
        // has an operator (enforced in the DB).
        status: modeCfg.initialStatus,
        category: category || 'other',
        capacity: modeCfg.occurrences && capacity.trim() ? Number(capacity) : null,
        is_paid: modeCfg.paidTickets ? isPaid : false,
        ticket_price:
          modeCfg.paidTickets && isPaid && parsedPrice && parsedPrice > 0 ? parsedPrice : null,
        currency: modeCfg.paidTickets && isPaid ? currency : 'USD',
        slot_duration: modeCfg.serviceDuration ? parseInt(slotDuration, 10) : null,
        calendar_horizon: modeCfg.slots ? calendarHorizon : 'month',
        address: address.trim(),
        city: city.trim(),
        postcode: postcode.trim() || null,
        state_region: stateRegion.trim() || null,
        country: country.trim(),
        country_code: countryCode || null,
        latitude: latitude ? Number(latitude) : null,
        longitude: longitude ? Number(longitude) : null,
        working_hours: buildWorkingHoursJson() as any,
        default_locale: knownLocale,
        add_self_as_operator: addSelfAsOperator,
        monitor_auto_print: autoPrint,
        monitor_qr_scanner: qrScanner,
        ...(occurrences.length > 0 ? { occurrences } : {}),
      });
    } catch (e) {
      setError(queueMutationError(e, t));
      setLoading(false);
      return;
    }
    if (!queue) {
      setError(t('common.error'));
      setLoading(false);
      return;
    }
    if (addSelfAsOperator) await refreshProfile();
    // Legacy monitor access is created on demand from settings; equipment is optional.
    // Queue the (unmetered, text-API) translations and leave immediately: the
    // job row itself is the pending marker and the manage screen renders the
    // status banner from it. Never throws — creation must not fail for this.
    await generateCreateTranslations('queue', queue.id, targetLocales);
    setLoading(false);
    router.replace(`${lhref('')}/owner/queues/${queue.id}/launch` as any);
  }

  function validateStep(s: number): string | null {
    switch (s) {
      case 1:
        return mode ? null : t('queue.errNoMode');
      case 2:
        if (!name.trim()) return t('queue.errNoName');
        if (!category) return t('queue.errRequired', { field: t('queue.categoryLabel') });
        if (!address.trim()) return t('queue.errRequired', { field: t('queue.address') });
        if (!country) return t('queue.errRequired', { field: t('queue.country') });
        if (modeCfg.occurrences && !validCapacity(capacity)) return t('queue.errCapacity');
        if (
          modeCfg.paidTickets &&
          isPaid &&
          (!Number.isFinite(Number(ticketPrice)) || Number(ticketPrice) <= 0)
        )
          return t('queue.form.invalidPrice');
        if (Math.abs(Number(latitude)) > 90 || Math.abs(Number(longitude)) > 180)
          return t('queue.form.invalidLocation');
        return null;
      case 3:
        for (const d of modeCfg.workingHours ? DAYS : []) {
          const wh = workingHours[d.key];
          if (wh.enabled) {
            if (!validClock(wh.start) || !validClock(wh.end, true))
              return t('queue.errTimeFormat', { day: t(d.labelKey) });
          }
        }
        for (const o of modeCfg.workingHours ? dateOverrides : []) {
          if (o.date && !/^\d{4}-\d{2}-\d{2}$/.test(o.date)) return t('queue.errDateFormat');
          if (!o.closed && o.date) {
            if (!validClock(o.start) || !validClock(o.end, true))
              return t('queue.errTimeFormat', { day: o.date });
          }
        }
        if (modeCfg.slots) {
          if (!validSlotDuration(slotDuration)) return t('queue.errSlotDuration');
        }
        if (modeCfg.occurrences) {
          if (attendanceDates.length === 0) return t('attendance.dates.required');
          if (!validClock(attendanceStart) || !validClock(attendanceEnd)) {
            return t('queue.errTimeFormat', { day: attendanceDates[0] });
          }
          if (attendanceEnd <= attendanceStart) return t('attendance.dates.endAfterStart');
          for (const date of attendanceDates) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return t('queue.errDateFormat');
            // Forward-only (dates are local `YYYY-MM-DD`, which compare as
            // strings); a same-day-but-earlier time is caught by the backend.
            if (todayDate && date < todayDate) return t('attendance.dates.pastDate');
          }
        }
        return null;
      case 4:
        return scope === 'org' ? (org ? null : t('queue.errNoOrg')) : null;
      default:
        return null;
    }
  }

  function handleNext() {
    goToStep(step + 1);
  }

  // Jumping back is always allowed; jumping forward requires every earlier
  // step to pass validation, otherwise we stop on the first invalid one.
  function goToStep(target: number) {
    if (target === step) return;
    if (target < step) {
      setError(null);
      setStep(target);
      return;
    }
    for (let s = 1; s < target; s++) {
      const err = validateStep(s);
      if (err) {
        setError(err);
        setStep(s);
        return;
      }
    }
    setError(null);
    setStep(target);
  }

  function renderStep() {
    switch (step) {
      case 1:
        return (
          <ThemedView style={styles.step}>
            <ThemedText type="title">{t('queue.pickMode')}</ThemedText>
            {MODES.map((m) =>
              m.disabled ? (
                <ThemedView key={m.value} style={[styles.card, styles.cardDisabled]}>
                  <ThemedView style={styles.comingSoonRow}>
                    <ThemedText type="subtitle" style={{ opacity: 0.4 }}>
                      {t(m.labelKey)}
                    </ThemedText>
                    <ThemedText type="small" style={styles.comingSoonBadge}>
                      {t('queue.comingSoon')}
                    </ThemedText>
                  </ThemedView>
                  <ThemedText style={{ opacity: 0.4 }}>{t(m.descKey)}</ThemedText>
                </ThemedView>
              ) : (
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: mode === m.value }}
                  aria-checked={mode === m.value}
                  key={m.value}
                  style={[
                    styles.card,
                    mode === m.value && {
                      borderColor: theme.primary,
                      backgroundColor: theme.backgroundSelected,
                    },
                  ]}
                  onPress={() => {
                    setMode(m.value);
                    setError(null);
                    setStep(2);
                  }}
                >
                  <ThemedText type="subtitle">{t(m.labelKey)}</ThemedText>
                  <ThemedText>{t(m.descKey)}</ThemedText>
                </Pressable>
              ),
            )}
            {error && (
              <ThemedText accessibilityRole="alert" style={{ color: theme.danger }}>
                {error}
              </ThemedText>
            )}
          </ThemedView>
        );

      case 2:
        return (
          <ScrollView style={styles.stepScroll} contentContainerStyle={styles.stepContent}>
            <ThemedText type="title">{t('queue.basicInfo')}</ThemedText>

            {targetLocales.length > 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                {t('translations.createHint', { count: targetLocales.length })}
              </ThemedText>
            ) : null}

            <SectionCard>
              <ThemedText type="small">{t('queue.name')}</ThemedText>
              <ThemedInput
                accessibilityLabel={t('queue.name')}
                value={name}
                onChangeText={setName}
              />
              <ThemedText type="small">{t('queue.description')}</ThemedText>
              <ThemedInput value={description} onChangeText={setDescription} multiline />

              <QueueCoverPicker value={coverUrl} onChange={setCoverUrl} />

              <ThemedText type="smallBold">{t('queue.categoryLabel')}</ThemedText>
              <PickerModal
                value={category}
                options={QUEUE_CATEGORIES.map((cat) => ({
                  value: cat.value,
                  label: t(cat.labelKey),
                }))}
                onSelect={setCategory}
                placeholder={t('queue.categoryLabel')}
              />

              {modeCfg.occurrences && (
                <>
                  <ThemedText type="small">{t('queue.capacity')}</ThemedText>
                  <ThemedInput
                    accessibilityLabel={t('queue.capacity')}
                    placeholder={t('queue.form.unlimited')}
                    value={capacity}
                    onChangeText={setCapacity}
                    keyboardType="number-pad"
                  />
                </>
              )}
            </SectionCard>

            {modeCfg.paidTickets && (
              <SectionCard>
                <View style={styles.paidToggle}>
                  <ThemedText type="small">{t('queue.paidQueue')}</ThemedText>
                  <Pressable
                    style={[styles.toggle, isPaid && { backgroundColor: theme.primary }]}
                    onPress={() => setIsPaid(!isPaid)}
                  >
                    <View style={[styles.toggleKnob, isPaid && styles.toggleKnobActive]} />
                  </Pressable>
                </View>
                {isPaid && (
                  <View style={styles.row}>
                    <View style={styles.half}>
                      <ThemedText type="small">{t('queue.ticketPrice')}</ThemedText>
                      <ThemedInput
                        value={ticketPrice}
                        onChangeText={setTicketPrice}
                        keyboardType="decimal-pad"
                        placeholder="0.00"
                      />
                    </View>
                    <View style={{ width: 100 }}>
                      <ThemedText type="small">{t('queue.currency')}</ThemedText>
                      <PickerModal
                        value={currency}
                        options={[
                          { label: 'USD', value: 'USD' },
                          { label: 'EUR', value: 'EUR' },
                          { label: 'AMD', value: 'AMD' },
                          { label: 'GBP', value: 'GBP' },
                        ]}
                        onSelect={setCurrency}
                        placeholder={t('queue.currency')}
                      />
                    </View>
                  </View>
                )}
              </SectionCard>
            )}

            <SectionCard title={t('queue.location')}>
              <ThemedText type="small">{t('queue.address')}</ThemedText>
              <ThemedInput
                accessibilityLabel={t('queue.address')}
                value={address}
                onChangeText={(value) => {
                  setAddress(value);
                  clearCoordinates();
                }}
              />
              <View style={styles.row}>
                <View style={styles.half}>
                  <ThemedText type="small">{t('queue.country')}</ThemedText>
                  <PickerModal
                    searchable
                    value={countryCode}
                    options={countryOptions}
                    onSelect={(code) => {
                      setCountryCode(code);
                      setCity('');
                      clearCoordinates();
                      const c = countryOptions.find((x) => x.value === code);
                      if (c) setCountry(c.label);
                    }}
                    placeholder={t('queue.selectCountry')}
                  />
                </View>
                <View style={styles.half}>
                  <ThemedText type="small">{t('queue.postcode')}</ThemedText>
                  <ThemedInput
                    value={postcode}
                    onChangeText={(value) => {
                      setPostcode(value);
                      clearCoordinates();
                    }}
                  />
                </View>
              </View>
              <View style={styles.row}>
                <View style={styles.half}>
                  <ThemedText type="small">{t('queue.city')}</ThemedText>
                  <ThemedInput
                    accessibilityLabel={t('queue.city')}
                    value={city}
                    onChangeText={(value) => {
                      setCity(value);
                      clearCoordinates();
                    }}
                  />
                </View>
                <View style={styles.half}>
                  <ThemedText type="small">{t('queue.stateRegion')}</ThemedText>
                  <ThemedInput
                    value={stateRegion}
                    onChangeText={(value) => {
                      setStateRegion(value);
                      clearCoordinates();
                    }}
                  />
                </View>
              </View>
              <ThemedText type="small" themeColor="textSecondary">
                {t('queue.form.coordinatesOptional')}
              </ThemedText>
              <Button
                title={t('org.locate')}
                variant="secondary"
                onPress={locateAddress}
                loading={locatingAddress}
                disabled={!address.trim() || !country}
              />
              {geoError && (
                <ThemedText accessibilityRole="alert">{t('org.locateFailed')}</ThemedText>
              )}
              {latitude && longitude ? (
                <ThemedText type="small">
                  {t('org.locatedAt', {
                    coords: `${Number(latitude).toFixed(5)}, ${Number(longitude).toFixed(5)}`,
                  })}
                </ThemedText>
              ) : null}
              <LocationPicker
                onLocationSelect={handleLocationSelect}
                latitude={latitude ? Number(latitude) : null}
                longitude={longitude ? Number(longitude) : null}
                defaultCenter={
                  location?.latitude != null && location.longitude != null
                    ? { latitude: location.latitude, longitude: location.longitude }
                    : null
                }
              />
            </SectionCard>

            {error && (
              <ThemedText accessibilityRole="alert" style={{ color: theme.danger }}>
                {error}
              </ThemedText>
            )}
            <View style={styles.navRow}>
              <Button title={t('common.back')} variant="secondary" onPress={() => setStep(1)} />
              <Button title={t('common.next')} onPress={handleNext} />
            </View>
          </ScrollView>
        );

      case 3:
        return (
          <ScrollView style={styles.stepScroll} contentContainerStyle={styles.stepContent}>
            <ThemedText type="title">{t('queue.form.schedule')}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t(
                modeCfg.occurrences
                  ? 'queue.form.eventScheduleHint'
                  : 'queue.form.bookingScheduleHint',
              )}
            </ThemedText>
            {modeCfg.occurrences && (
              <SectionCard title={t('attendance.eventTime')}>
                <OccurrenceDatesEditor
                  dates={attendanceDates}
                  onChange={setAttendanceDates}
                  disabled={loading}
                />
                <View style={styles.timeRange}>
                  <TimeInput value={attendanceStart} onChange={setAttendanceStart} />
                  <ThemedText>–</ThemedText>
                  <TimeInput value={attendanceEnd} onChange={setAttendanceEnd} />
                </View>
              </SectionCard>
            )}

            {modeCfg.workingHours && (
              <>
                <SectionCard title={t('queue.workingHours')}>
                  {modeCfg.serviceDuration && (
                    <SlotDurationInput value={slotDuration} onChange={setSlotDuration} />
                  )}
                  {DAYS.map((d) => (
                    <View key={d.key} style={styles.dayRow}>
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
                        <ThemedText style={styles.whToggleText}>{t(d.labelKey)}</ThemedText>
                      </Pressable>
                      {workingHours[d.key].enabled && (
                        <View style={styles.timeRow}>
                          <TimeInput
                            value={workingHours[d.key].start}
                            onChange={(v) => updateDayTime(d.key, 'start', v)}
                          />
                          <ThemedText>–</ThemedText>
                          <TimeInput
                            value={workingHours[d.key].end}
                            onChange={(v) => updateDayTime(d.key, 'end', v)}
                          />
                        </View>
                      )}
                    </View>
                  ))}
                </SectionCard>

                <SectionCard title={t('queue.dateOverrides')}>
                  {dateOverrides.map((ov, i) => (
                    <View key={i} style={styles.overrideRow}>
                      <View style={styles.overrideFields}>
                        <DateInput
                          value={ov.date}
                          onChange={(v) => updateDateOverride(i, { date: v })}
                        />
                        <View style={styles.overrideControls}>
                          <Pressable
                            style={[styles.dayToggle, { backgroundColor: theme.backgroundElement }]}
                            onPress={() => updateDateOverride(i, { closed: !ov.closed })}
                          >
                            <ThemedText style={styles.whToggleText}>
                              {ov.closed ? t('common.closed') : t('common.open')}
                            </ThemedText>
                          </Pressable>
                          {!ov.closed && (
                            <View style={styles.timeRow}>
                              <TimeInput
                                value={ov.start}
                                onChange={(v) => updateDateOverride(i, { start: v })}
                              />
                              <ThemedText>–</ThemedText>
                              <TimeInput
                                value={ov.end}
                                onChange={(v) => updateDateOverride(i, { end: v })}
                              />
                            </View>
                          )}
                        </View>
                      </View>
                      <Pressable onPress={() => removeDateOverride(i)}>
                        <ThemedText style={[styles.removeBtn, { color: theme.danger }]}>
                          ✕
                        </ThemedText>
                      </Pressable>
                    </View>
                  ))}
                  <Button
                    title={t('queue.addOverride')}
                    variant="secondary"
                    onPress={addDateOverride}
                  />
                </SectionCard>
              </>
            )}

            {modeCfg.slots && (
              <SectionCard title={t('queue.slotConfig')}>
                {modeCfg.slots && (
                  <>
                    <ThemedText type="small">{t('queue.horizon.label')}</ThemedText>
                    <View style={styles.chipWrap}>
                      {CALENDAR_HORIZONS.map((h) => (
                        <Pressable
                          key={h.value}
                          style={[
                            styles.categoryChip,
                            calendarHorizon === h.value && {
                              backgroundColor: theme.primary,
                              borderColor: theme.primary,
                            },
                          ]}
                          onPress={() => setCalendarHorizon(h.value)}
                        >
                          <ThemedText style={calendarHorizon === h.value ? { color: '#fff' } : {}}>
                            {t(h.labelKey)}
                          </ThemedText>
                        </Pressable>
                      ))}
                    </View>
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('queue.horizon.hint')}
                    </ThemedText>
                  </>
                )}
              </SectionCard>
            )}

            <SectionCard title={t('queue.monitor')}>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityLabel={t('queue.addSelfAsOperator')}
                accessibilityState={{ checked: addSelfAsOperator }}
                aria-checked={addSelfAsOperator}
                onPress={() => setAddSelfAsOperator(!addSelfAsOperator)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: Spacing.two,
                  minHeight: 44,
                }}
              >
                <ThemedText
                  style={{
                    borderWidth: 1,
                    borderColor: theme.buttonBorder,
                    borderRadius: 5,
                    width: 26,
                    height: 26,
                    textAlign: 'center',
                    backgroundColor: addSelfAsOperator ? theme.primary : 'transparent',
                    color: addSelfAsOperator ? theme.textOnPrimary : theme.buttonText,
                  }}
                  accessible={false}
                >
                  {addSelfAsOperator ? '\u2713' : ''}
                </ThemedText>
                <ThemedText style={{ flex: 1 }}>{t('queue.addSelfAsOperator')}</ThemedText>
              </Pressable>
              <ThemedText type="small" themeColor="textSecondary">
                {t('launch.wizard.selfHint')}
              </ThemedText>
              <Button
                title={t('launch.wizard.equipment')}
                variant="ghost"
                accessibilityState={{ expanded: equipmentOpen }}
                onPress={() => setEquipmentOpen(!equipmentOpen)}
              />
              {equipmentOpen ? (
                <>
                  <ThemedText type="small">{t('launch.optionalEquipment')}</ThemedText>
                  <QueueQrScannerSetting
                    enabled={qrScanner}
                    onChange={setQrScanner}
                    disabled={loading}
                  />
                  <QueueAutoPrintingSetting
                    enabled={autoPrint}
                    onChange={setAutoPrint}
                    disabled={loading}
                  />
                </>
              ) : null}
            </SectionCard>
            {error && <ThemedText style={{ color: theme.danger }}>{error}</ThemedText>}
            <View style={styles.navRow}>
              <Button title={t('common.back')} variant="secondary" onPress={() => setStep(2)} />
              <Button title={t('common.next')} onPress={handleNext} />
            </View>
          </ScrollView>
        );

      case 4:
        return (
          <ScrollView style={styles.stepScroll} contentContainerStyle={styles.stepContent}>
            <ThemedText type="title">{t('queue.confirm')}</ThemedText>
            <SectionCard title={t('queue.form.sharing')}>
              {loadingOrg ? (
                <ThemedText>{t('common.loading')}</ThemedText>
              ) : (
                <>
                  <Pressable
                    style={[
                      styles.card,
                      scope === 'org' && {
                        borderColor: theme.primary,
                        backgroundColor: theme.backgroundSelected,
                      },
                      !org && styles.cardDisabled,
                    ]}
                    onPress={() => {
                      if (!org || loading) return;
                      setScope('org');
                      setError(null);
                    }}
                  >
                    <View style={styles.scopeHeader}>
                      <Building2 size={18} color={theme.text} />
                      <ThemedText type="subtitle">{t('queue.scopeOrg')}</ThemedText>
                    </View>
                    <ThemedText type="small" themeColor="textSecondary">
                      {org?.status === 'confirmed'
                        ? t('queue.scopeOrgDesc')
                        : t('queue.scopeOrgPending')}
                    </ThemedText>
                    {org && <ThemedText type="small">{org.name}</ThemedText>}
                    {!org && (
                      <ThemedText type="small" themeColor="textSecondary">
                        {t('queue.scopeNoOrg')}
                      </ThemedText>
                    )}
                  </Pressable>

                  <Pressable
                    style={[
                      styles.card,
                      scope === 'direct' && {
                        borderColor: theme.primary,
                        backgroundColor: theme.backgroundSelected,
                      },
                    ]}
                    onPress={() => {
                      setScope('direct');
                      setError(null);
                    }}
                  >
                    <View style={styles.scopeHeader}>
                      <Link2 size={18} color={theme.text} />
                      <ThemedText type="subtitle">{t('queue.scopeDirect')}</ThemedText>
                    </View>
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('queue.scopeDirectDesc')}
                    </ThemedText>
                  </Pressable>

                  {error && <ThemedText style={{ color: theme.danger }}>{error}</ThemedText>}
                </>
              )}
            </SectionCard>
            {modeCfg.requiresStaffedServiceToActivate && (
              <SectionCard>
                <ThemedText type="small">{t('queue.activationHint')}</ThemedText>
              </SectionCard>
            )}

            <SectionCard>
              <ThemedText>
                {t(addSelfAsOperator ? 'launch.wizard.selfYes' : 'launch.wizard.selfNo')}
              </ThemedText>
              <View style={styles.reviewRow}>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('queue.mode')}
                </ThemedText>
                <ThemedText>{t(MODES.find((m) => m.value === mode)?.labelKey ?? '')}</ThemedText>
              </View>
              <View style={styles.reviewRow}>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('queue.org')}
                </ThemedText>
                <ThemedText>
                  {scope === 'org' ? (org?.name ?? '—') : t('queue.scopeDirect')}
                </ThemedText>
              </View>
              <View style={styles.reviewRow}>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('queue.name')}
                </ThemedText>
                <ThemedText>{name}</ThemedText>
              </View>
              {description ? (
                <View style={styles.reviewRow}>
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('queue.description')}
                  </ThemedText>
                  <ThemedText>{description}</ThemedText>
                </View>
              ) : null}
              {modeCfg.occurrences && capacity ? (
                <View style={styles.reviewRow}>
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('queue.capacity')}
                  </ThemedText>
                  <ThemedText>{capacity}</ThemedText>
                </View>
              ) : null}
              {modeCfg.occurrences && (
                <View style={styles.reviewRow}>
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('attendance.eventTime')}
                  </ThemedText>
                  <ThemedText>
                    {t('attendance.dates.selected', { count: attendanceDates.length })} ·{' '}
                    {attendanceStart}–{attendanceEnd}
                  </ThemedText>
                </View>
              )}
              {address || city || country ? (
                <View style={styles.reviewRow}>
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('queue.location')}
                  </ThemedText>
                  <ThemedText>{[address, city, country].filter(Boolean).join(', ')}</ThemedText>
                </View>
              ) : null}
              {modeCfg.workingHours &&
                Object.keys(buildWorkingHoursJson()).filter((k) => k !== 'overrides').length >
                  0 && (
                  <View style={styles.reviewRow}>
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('queue.workingHours')}
                    </ThemedText>
                    <ThemedText>
                      {Object.keys(buildWorkingHoursJson()).filter((k) => k !== 'overrides').length}{' '}
                      {t('days.active')}
                    </ThemedText>
                  </View>
                )}
              {modeCfg.workingHours && dateOverrides.filter((o) => o.date.trim()).length > 0 && (
                <View style={styles.reviewRow}>
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('queue.dateOverrides')}
                  </ThemedText>
                  <ThemedText>
                    {dateOverrides.filter((o) => o.date.trim()).length} {t('days.dates')}
                  </ThemedText>
                </View>
              )}
            </SectionCard>

            {error && <ThemedText style={{ color: theme.danger }}>{error}</ThemedText>}
            <View style={styles.navRow}>
              <Button title={t('common.back')} variant="secondary" onPress={() => setStep(3)} />
              <Button
                title={loading ? t('common.loading') : t('queue.create')}
                onPress={handleCreate}
                loading={loading}
              />
            </View>
          </ScrollView>
        );

      default:
        return null;
    }
  }

  return (
    <RequireRole role="owner">
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <Stack.Screen
          options={{
            title: t(
              step === 1
                ? 'queue.form.createTitle'
                : modeCfg.occurrences
                  ? 'queue.form.createEvent'
                  : 'queue.form.createBooking',
            ),
          }}
        />
        <ThemedView style={styles.progress}>
          {[1, 2, 3, 4].map((s) => {
            const done = s <= step;
            return (
              <Pressable
                key={s}
                style={[
                  styles.stepCircle,
                  { borderColor: done ? theme.primary : 'rgba(128,128,128,0.45)' },
                  done && { backgroundColor: theme.primary },
                  s === step && styles.stepCircleActive,
                ]}
                onPress={() => goToStep(s)}
                accessibilityRole="button"
                accessibilityState={{ selected: s === step }}
                accessibilityLabel={t(`queue.form.step${s}`)}
                disabled={loading}
              >
                <ThemedText
                  style={[styles.stepCircleText, { color: done ? '#fff' : theme.textSecondary }]}
                >
                  {t(`queue.form.step${s}`)}
                </ThemedText>
              </Pressable>
            );
          })}
        </ThemedView>
        {renderStep()}
      </SafeAreaView>
    </RequireRole>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  categoryChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.45)',
  },
  progress: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.two,
    flexWrap: 'wrap',
    paddingVertical: Spacing.three,
  },
  stepCircle: {
    minHeight: 40,
    paddingHorizontal: Spacing.two,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepCircleActive: { borderWidth: 2 },
  stepCircleText: { fontSize: 15, fontWeight: '600' },
  step: { flex: 1, paddingHorizontal: Spacing.four, gap: Spacing.two, ...contentColumn() },
  stepScroll: { flex: 1, width: '100%' },
  stepContent: {
    ...contentColumn(),
    paddingHorizontal: Spacing.four,
    gap: Spacing.three,
    paddingBottom: 40,
  },
  card: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.45)',
    gap: Spacing.one,
  },
  navRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: Spacing.two },
  scopeHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  stepBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(128,128,128,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: { fontSize: 20, fontWeight: '600' },
  sectionCard: {
    padding: Spacing.three,
    gap: Spacing.two,
    borderRadius: Spacing.three,
    borderWidth: 1,
  },
  sectionCardTitle: { marginBottom: Spacing.half },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one },
  row: { flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-end' },
  half: { flex: 1 },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  dayToggle: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.one, borderRadius: 8 },
  dayToggleFixed: { width: 96, alignItems: 'center' },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  whToggleText: { fontWeight: '600', fontSize: 13 },
  overrideRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  overrideFields: { flex: 1, gap: Spacing.one },
  overrideControls: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  slotDurationGroup: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  reviewRow: { gap: Spacing.half },
  timeRange: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  removeBtn: {
    fontSize: 18,
    padding: Spacing.one,
    marginTop: Spacing.one,
  },
  cardDisabled: { opacity: 0.6 },
  comingSoonRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  comingSoonBadge: {
    backgroundColor: 'rgba(128,128,128,0.45)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    overflow: 'hidden',
    fontSize: 11,
  },
  paidToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.two,
    marginTop: Spacing.one,
  },
  toggle: {
    width: 48,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(128,128,128,0.45)',
    padding: 2,
    justifyContent: 'center',
  },
  toggleKnob: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#fff',
  },
  toggleKnobActive: {
    alignSelf: 'flex-end',
  },
});
