import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { DateInput } from '@/components/date-input';
import { LocationPicker } from '@/components/location-picker';
import { PickerModal } from '@/components/picker-modal';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { TimeInput } from '@/components/time-input';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { QUEUE_CATEGORIES } from '@/lib/constants/categories';
import { COUNTRIES, getCountry } from '@/lib/constants/countries';
import { getMyOrganizations } from '@/lib/api/organizations';
import { createQueue } from '@/lib/api/queues';
import type { Tables } from '@/types/database';

type Organization = Tables<'organizations'>;
type QueueMode = 'queue' | 'booking' | 'attendance';
type VerifMethod = 'none' | 'qr' | 'geolocation' | 'otp';

interface ModeOption {
  value: QueueMode;
  labelKey: string;
  descKey: string;
}

const MODES: ModeOption[] = [
  { value: 'queue', labelKey: 'queue.modeQueue', descKey: 'queue.modeQueueDesc' },
  { value: 'booking', labelKey: 'queue.modeBooking', descKey: 'queue.modeBookingDesc' },
  { value: 'attendance', labelKey: 'queue.modeAttendance', descKey: 'queue.modeAttendanceDesc' },
];

const VERIF_METHODS: { value: VerifMethod; labelKey: string }[] = [
  { value: 'none', labelKey: 'queue.verifNone' },
  { value: 'qr', labelKey: 'queue.verifQr' },
  { value: 'geolocation', labelKey: 'queue.verifGeo' },
  { value: 'otp', labelKey: 'queue.verifOtp' },
];

type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
type DayHours = { enabled: boolean; start: string; end: string };
type DateOverride = { date: string; closed: boolean; start: string; end: string };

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

export default function CreateQueueScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { user } = useAuth();
  const { orgId } = useLocalSearchParams<{ orgId?: string }>();

  // Step
  const [step, setStep] = useState(orgId ? 2 : 1);

  // Step 1: org
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(orgId ?? null);

  // Step 2: mode
  const [mode, setMode] = useState<QueueMode | null>(null);

  // Step 3: info
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [capacity, setCapacity] = useState('');
  const [category, setCategory] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [countryCode, setCountryCode] = useState('');
  const [postcode, setPostcode] = useState('');
  const [stateRegion, setStateRegion] = useState('');
  const [country, setCountry] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');

  function handleLocationSelect(
    lat: number,
    lng: number,
    addr: { address: string; city: string; postcode: string; stateRegion: string; country: string; countryCode: string },
  ) {
    setLatitude(String(lat));
    setLongitude(String(lng));
    setAddress(addr.address || '');
    setPostcode(addr.postcode || '');
    setStateRegion(addr.stateRegion || '');
    const cc = addr.countryCode || '';
    setCountryCode(cc);
    let match = cc ? COUNTRIES.find((c) => c.code === cc) : null;
    if (!match && addr.country) {
      match = COUNTRIES.find((c) => c.name.toLowerCase() === addr.country!.toLowerCase()) ?? null;
    }
    setCountry(match ? match.name : addr.country || '');
    if (match && addr.city && match.cities.includes(addr.city)) {
      setCity(addr.city);
    } else {
      setCity(addr.city || '');
    }
  }

  const countryCities = countryCode ? getCountry(countryCode)?.cities ?? [] : [];
  const countryOptions = (() => {
    const opts = COUNTRIES.map((c) => ({ label: c.name, value: c.code }));
    if (countryCode && !opts.some((o) => o.value === countryCode)) {
      opts.push({ label: country, value: countryCode });
    }
    return opts;
  })();
  const cityOptions = countryCode && countryCities.length > 0
    ? [...new Set([...countryCities, city])]
    : (city ? [city] : []);
  const [workingHours, setWorkingHours] = useState<Record<DayKey, DayHours>>(DEFAULT_WH);

  // Step 3b: booking slots (only for booking mode)
  const [slotDuration, setSlotDuration] = useState('30');

  // Date overrides (holidays / custom days)
  const [dateOverrides, setDateOverrides] = useState<DateOverride[]>([]);

  // Step 4: verification
  const [verifMethod, setVerifMethod] = useState<VerifMethod>('none');

  // General
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingOrgs, setLoadingOrgs] = useState(true);

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      setLoadingOrgs(true);
      getMyOrganizations(user.id).then((d) => {
        setOrgs(d);
        if (d.length === 1 && !orgId) { setSelectedOrgId(d[0].id); setStep(2); }
        setLoadingOrgs(false);
      });
    }, [user, orgId])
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
    setDateOverrides((prev) => [
      ...prev,
      { date: '', closed: true, start: '09:00', end: '17:00' },
    ]);
  }

  function updateDateOverride(index: number, updates: Partial<DateOverride>) {
    setDateOverrides((prev) =>
      prev.map((o, i) => (i === index ? { ...o, ...updates } : o)),
    );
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
    const stepErr = validateStep();
    if (stepErr) { setError(stepErr); return; }
    if (!user) return;
    setLoading(true);
    setError(null);
    const { error: err } = await createQueue({
      organization_id: selectedOrgId!,
      owner_id: user.id,
      name: name.trim(),
      description: description.trim() || null,
      mode: mode!,
      status: 'active',
      category: category || 'other',
      capacity: capacity ? parseInt(capacity, 10) : null,
      verification_method: verifMethod,
      address: address.trim(),
      city: city.trim(),
      postcode: postcode.trim() || null,
      state_region: stateRegion.trim() || null,
      country: country.trim(),
      country_code: countryCode || null,
      latitude: parseFloat(latitude),
      longitude: parseFloat(longitude),
      working_hours: buildWorkingHoursJson() as any,
    }).then((r) => ({ error: r ? null : new Error('Failed to create queue'), data: r }));
    if (err) setError(err.message);
    else if (router.canGoBack()) router.back();
    else if (selectedOrgId) router.replace(`/(app)/organizations/${selectedOrgId}` as any);
    else router.replace('/(app)/owner' as any);
    setLoading(false);
  }

  function validateStep(): string | null {
    switch (step) {
      case 1:
        return selectedOrgId ? null : t('queue.errNoOrg');
      case 2:
        return mode ? null : t('queue.errNoMode');
      case 3:
        if (!name.trim()) return t('queue.errNoName');
        if (!category) return t('queue.errRequired', { field: t('queue.categoryLabel') });
        if (!address.trim()) return t('queue.errRequired', { field: t('queue.address') });
        if (!country) return t('queue.errRequired', { field: t('queue.country') });
        if (!latitude.trim() || !/^-?\d+(\.\d+)?$/.test(latitude.trim())) return t('queue.errRequired', { field: t('queue.latitude') });
        if (!longitude.trim() || !/^-?\d+(\.\d+)?$/.test(longitude.trim())) return t('queue.errRequired', { field: t('queue.longitude') });
        for (const d of DAYS) {
          const wh = workingHours[d.key];
          if (wh.enabled) {
            if (!/^\d{2}:\d{2}$/.test(wh.start) || !/^\d{2}:\d{2}$/.test(wh.end))
              return t('queue.errTimeFormat', { day: t(d.labelKey) });
          }
        }
        for (const o of dateOverrides) {
          if (o.date && !/^\d{4}-\d{2}-\d{2}$/.test(o.date))
            return t('queue.errDateFormat');
          if (!o.closed && o.date) {
            if (!/^\d{2}:\d{2}$/.test(o.start) || !/^\d{2}:\d{2}$/.test(o.end))
              return t('queue.errTimeFormat', { day: o.date });
          }
        }
        if (mode === 'booking') {
          const dur = parseInt(slotDuration, 10);
          if (isNaN(dur) || dur < 1) return t('queue.errSlotDuration');
        }
        return null;
      default:
        return null;
    }
  }

  function handleNext() {
    const err = validateStep();
    if (err) { setError(err); return; }
    setError(null);
    setStep((s) => s + 1);
  }

  function renderStep() {
    switch (step) {
      case 1:
        return (
          <ThemedView style={styles.step}>
            <ThemedText type="title">{t('queue.selectOrg')}</ThemedText>
            {loadingOrgs ? (
              <ThemedText>{t('common.loading')}</ThemedText>
            ) : orgs.length === 0 ? (
              <ThemedView>
                <ThemedText>{t('queue.noOrgs')}</ThemedText>
                <Pressable style={styles.primaryBtn} onPress={() => router.push('/(app)/create-org' as any)}>
                  <ThemedText style={styles.btnText}>{t('org.create')}</ThemedText>
                </Pressable>
              </ThemedView>
            ) : (
              <FlatList
                data={orgs}
                keyExtractor={(i) => i.id}
                contentContainerStyle={{ gap: Spacing.two }}
                renderItem={({ item }) => (
                  <Pressable
                    style={[styles.card, selectedOrgId === item.id && { borderColor: theme.border, backgroundColor: theme.backgroundSelected }]}
                    onPress={() => { setSelectedOrgId(item.id); setStep(2); }}
                  >
                    <ThemedText type="subtitle">{item.name}</ThemedText>
                    {item.description && <ThemedText>{item.description}</ThemedText>}
                  </Pressable>
                )}
              />
            )}
          </ThemedView>
        );

      case 2:
        return (
          <ThemedView style={styles.step}>
            <ThemedText type="title">{t('queue.pickMode')}</ThemedText>
            {MODES.map((m) => (
              <Pressable
                key={m.value}
                style={[styles.card, mode === m.value && { borderColor: theme.border, backgroundColor: theme.backgroundSelected }]}
                onPress={() => { setMode(m.value); setStep(3); }}
              >
                <ThemedText type="subtitle">{t(m.labelKey)}</ThemedText>
                <ThemedText>{t(m.descKey)}</ThemedText>
              </Pressable>
            ))}
          </ThemedView>
        );

      case 3:
        return (
          <ScrollView style={styles.step} contentContainerStyle={{ gap: Spacing.three, paddingBottom: 40 }}>
            <ThemedText type="title">{t('queue.basicInfo')}</ThemedText>

            <ThemedText type="small">{t('queue.name')}</ThemedText>
            <ThemedInput
              value={name}
              onChangeText={setName}
            />
            <ThemedText type="small">{t('queue.description')}</ThemedText>
            <ThemedInput
              value={description}
              onChangeText={setDescription}
              multiline
            />

            <ThemedText type="smallBold">{t('queue.categoryLabel')}</ThemedText>
            <ThemedView style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one }}>
              {QUEUE_CATEGORIES.map((cat) => (
                <Pressable
                  key={cat.value}
                  style={[styles.categoryChip, { borderColor: cat.color }, category === cat.value && { backgroundColor: cat.color }]}
                  onPress={() => setCategory(cat.value)}
                >
                  <ThemedText style={category === cat.value ? { color: '#fff' } : {}}>
                    {t(cat.labelKey)}
                  </ThemedText>
                </Pressable>
              ))}
            </ThemedView>

            {mode !== 'attendance' && (
              <>
                <ThemedText type="small">{t('queue.capacity')}</ThemedText>
                <ThemedInput
                  value={capacity}
                  onChangeText={setCapacity}
                  keyboardType="number-pad"
                />
              </>
            )}

            <ThemedText type="smallBold">{t('queue.location')}</ThemedText>
            <ThemedText type="small">{t('queue.address')}</ThemedText>
            <ThemedInput
              value={address}
              onChangeText={setAddress}
            />
            <ThemedView style={{ flexDirection: 'row', gap: Spacing.two }}>
              <ThemedView style={{ flex: 1 }}>
                <ThemedText type="small">{t('queue.country')}</ThemedText>
                <PickerModal
                  value={countryCode}
                  options={countryOptions}
                  onSelect={(code) => { setCountryCode(code); setCity(''); const c = countryOptions.find((x) => x.value === code); if (c) setCountry(c.label); }}
                  placeholder={t('queue.selectCountry')}
                />
              </ThemedView>
              <ThemedView style={{ flex: 1 }}>
                <ThemedText type="small">{t('queue.postcode')}</ThemedText>
                <ThemedInput
                  value={postcode}
                  onChangeText={setPostcode}
                />
              </ThemedView>
            </ThemedView>
            <ThemedView style={{ flexDirection: 'row', gap: Spacing.two }}>
              <ThemedView style={{ flex: 1 }}>
                <ThemedText type="small">{t('queue.city')}</ThemedText>
                <PickerModal
                  value={city}
                  options={cityOptions.map((c) => ({ label: c, value: c }))}
                  onSelect={setCity}
                  placeholder={t('queue.selectCity')}
                />
              </ThemedView>
              <ThemedView style={{ flex: 1 }}>
                <ThemedText type="small">{t('queue.stateRegion')}</ThemedText>
                <ThemedInput
                  value={stateRegion}
                  onChangeText={setStateRegion}
                />
              </ThemedView>
            </ThemedView>
            <LocationPicker onLocationSelect={handleLocationSelect} />

            <ThemedText type="smallBold">{t('queue.workingHours')}</ThemedText>
            {DAYS.map((d) => (
              <ThemedView key={d.key} style={styles.whRow}>
                <Pressable
                  style={[{ backgroundColor: workingHours[d.key].enabled ? theme.backgroundSelected : theme.backgroundElement, paddingHorizontal: Spacing.three, paddingVertical: Spacing.one, borderRadius: 6 }]}
                  onPress={() => toggleDay(d.key)}
                >
                  <ThemedText style={styles.whToggleText}>{t(d.labelKey)}</ThemedText>
                </Pressable>
                {workingHours[d.key].enabled && (
                  <ThemedView style={{ flexDirection: 'row', gap: Spacing.one, alignItems: 'center' }}>
                    <TimeInput
                      value={workingHours[d.key].start}
                      onChange={(v) => updateDayTime(d.key, 'start', v)}
                    />
                    <ThemedText>–</ThemedText>
                    <TimeInput
                      value={workingHours[d.key].end}
                      onChange={(v) => updateDayTime(d.key, 'end', v)}
                    />
                  </ThemedView>
                )}
              </ThemedView>
            ))}

            <ThemedText type="smallBold">{t('queue.dateOverrides')}</ThemedText>
            {dateOverrides.map((ov, i) => (
              <ThemedView key={i} style={styles.overrideRow}>
                <ThemedView style={{ flex: 1, gap: Spacing.one }}>
                  <DateInput
                    value={ov.date}
                    onChange={(v) => updateDateOverride(i, { date: v })}
                  />
                  <ThemedView style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
                    <Pressable
                      style={[{ backgroundColor: ov.closed ? theme.backgroundSelected : theme.backgroundElement, paddingHorizontal: Spacing.three, paddingVertical: Spacing.one, borderRadius: 6 }]}
                      onPress={() => updateDateOverride(i, { closed: !ov.closed })}
                    >
                      <ThemedText style={styles.whToggleText}>
                        {ov.closed ? t('common.closed') : t('common.open')}
                      </ThemedText>
                    </Pressable>
                    {!ov.closed && (
                      <ThemedView style={{ flexDirection: 'row', gap: Spacing.one, alignItems: 'center' }}>
                        <TimeInput
                          value={ov.start}
                          onChange={(v) => updateDateOverride(i, { start: v })}
                        />
                        <ThemedText>–</ThemedText>
                        <TimeInput
                          value={ov.end}
                          onChange={(v) => updateDateOverride(i, { end: v })}
                        />
                      </ThemedView>
                    )}
                  </ThemedView>
                </ThemedView>
                <Pressable onPress={() => removeDateOverride(i)}>
                  <ThemedText style={styles.removeBtn}>✕</ThemedText>
                </Pressable>
              </ThemedView>
            ))}
            <Pressable style={styles.addOverrideBtn} onPress={addDateOverride}>
              <ThemedText style={styles.btnText}>{t('queue.addOverride')}</ThemedText>
            </Pressable>

            {mode === 'booking' && (
              <>
                <ThemedText type="smallBold">{t('queue.slotConfig')}</ThemedText>
                <ThemedText type="small">{t('queue.slotDuration')}</ThemedText>
                <ThemedInput
                  value={slotDuration}
                  onChangeText={setSlotDuration}
                  keyboardType="number-pad"
                />
              </>
            )}

            {error && <ThemedText style={styles.error}>{error}</ThemedText>}
            <ThemedView style={styles.navRow}>
              <Pressable style={styles.secondaryBtn} onPress={() => setStep(2)}>
                <ThemedText>{t('common.back')}</ThemedText>
              </Pressable>
              <Pressable style={styles.primaryBtn} onPress={handleNext}>
                <ThemedText style={styles.btnText}>{t('common.next')}</ThemedText>
              </Pressable>
            </ThemedView>
          </ScrollView>
        );

      case 4:
        return (
          <ThemedView style={styles.step}>
            <ThemedText type="title">{t('queue.verification')}</ThemedText>
            <ThemedText type="small">{t('queue.verifHint')}</ThemedText>
            {VERIF_METHODS.map((v) => (
              <Pressable
                key={v.value}
                style={[styles.card, verifMethod === v.value && { borderColor: theme.border, backgroundColor: theme.backgroundSelected }]}
                onPress={() => setVerifMethod(v.value)}
              >
                <ThemedText>{t(v.labelKey)}</ThemedText>
              </Pressable>
            ))}
            {error && <ThemedText style={styles.error}>{error}</ThemedText>}
            <ThemedView style={styles.navRow}>
              <Pressable style={styles.secondaryBtn} onPress={() => setStep(3)}>
                <ThemedText>{t('common.back')}</ThemedText>
              </Pressable>
              <Pressable style={styles.primaryBtn} onPress={handleNext}>
                <ThemedText style={styles.btnText}>{t('common.next')}</ThemedText>
              </Pressable>
            </ThemedView>
          </ThemedView>
        );

      case 5:
        return (
          <ThemedView style={styles.step}>
            <ThemedText type="title">{t('queue.confirm')}</ThemedText>
            <ThemedView style={styles.reviewItem}>
              <ThemedText type="smallBold">{t('queue.mode')}</ThemedText>
              <ThemedText>{t(MODES.find((m) => m.value === mode)?.labelKey ?? '')}</ThemedText>
            </ThemedView>
            <ThemedView style={styles.reviewItem}>
              <ThemedText type="smallBold">{t('queue.org')}</ThemedText>
              <ThemedText>{orgs.find((o) => o.id === selectedOrgId)?.name}</ThemedText>
            </ThemedView>
            <ThemedView style={styles.reviewItem}>
              <ThemedText type="smallBold">{t('queue.name')}</ThemedText>
              <ThemedText>{name}</ThemedText>
            </ThemedView>
            {description ? (
              <ThemedView style={styles.reviewItem}>
                <ThemedText type="smallBold">{t('queue.description')}</ThemedText>
                <ThemedText>{description}</ThemedText>
              </ThemedView>
            ) : null}
            {capacity ? (
              <ThemedView style={styles.reviewItem}>
                <ThemedText type="smallBold">{t('queue.capacity')}</ThemedText>
                <ThemedText>{capacity}</ThemedText>
              </ThemedView>
            ) : null}
            {address || city || country ? (
              <ThemedView style={styles.reviewItem}>
            <ThemedText type="smallBold">{t('queue.location')}</ThemedText>
                <ThemedText>{[address, city, country].filter(Boolean).join(', ')}</ThemedText>
              </ThemedView>
            ) : null}
            {Object.keys(buildWorkingHoursJson()).filter((k) => k !== 'overrides').length > 0 && (
              <ThemedView style={styles.reviewItem}>
                <ThemedText type="smallBold">{t('queue.workingHours')}</ThemedText>
                <ThemedText>{Object.keys(buildWorkingHoursJson()).filter((k) => k !== 'overrides').length} {t('days.active')}</ThemedText>
              </ThemedView>
            )}
            {dateOverrides.filter((o) => o.date.trim()).length > 0 && (
              <ThemedView style={styles.reviewItem}>
                <ThemedText type="smallBold">{t('queue.dateOverrides')}</ThemedText>
                <ThemedText>{dateOverrides.filter((o) => o.date.trim()).length} {t('days.dates')}</ThemedText>
              </ThemedView>
            )}
            <ThemedView style={styles.reviewItem}>
              <ThemedText type="smallBold">{t('queue.verification')}</ThemedText>
              <ThemedText>{t(VERIF_METHODS.find((v) => v.value === verifMethod)?.labelKey ?? '')}</ThemedText>
            </ThemedView>
            {error && <ThemedText style={styles.error}>{error}</ThemedText>}
            <ThemedView style={styles.navRow}>
              <Pressable style={styles.secondaryBtn} onPress={() => setStep(4)}>
                <ThemedText>{t('common.back')}</ThemedText>
              </Pressable>
              <Pressable style={styles.primaryBtn} onPress={handleCreate} disabled={loading}>
                <ThemedText style={styles.btnText}>{loading ? t('common.loading') : t('queue.create')}</ThemedText>
              </Pressable>
            </ThemedView>
          </ThemedView>
        );

      default:
        return null;
    }
  }

  return (
    <SafeAreaView style={styles.container}>
      <ThemedView style={styles.progress}>
        {[1, 2, 3, 4, 5].map((s) => (
          <ThemedView key={s} style={[styles.dot, s <= step && styles.dotActive]} />
        ))}
      </ThemedView>
      {renderStep()}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  categoryChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20, borderWidth: 1, borderColor: '#ccc' },
  progress: { flexDirection: 'row', justifyContent: 'center', gap: Spacing.two, paddingVertical: Spacing.three },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#ccc' },
  dotActive: { backgroundColor: '#333' },
  step: { flex: 1, paddingHorizontal: Spacing.four },
  card: {
    padding: Spacing.three,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#ccc',
    gap: Spacing.one,
  },
  primaryBtn: { backgroundColor: '#333', paddingHorizontal: Spacing.four, paddingVertical: Spacing.two, borderRadius: 8 },
  secondaryBtn: { paddingHorizontal: Spacing.four, paddingVertical: Spacing.two, borderRadius: 8, borderWidth: 1, borderColor: '#ccc' },
  btnText: { color: '#fff', fontWeight: '600' },
  navRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: Spacing.two },
  error: { color: 'red' },
  reviewItem: { gap: Spacing.half },
  whRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  whToggleText: { fontWeight: '600', fontSize: 13 },
  overrideRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  removeBtn: { color: '#b91c1c', fontSize: 18, padding: Spacing.one, marginTop: Spacing.one },
  addOverrideBtn: { backgroundColor: '#555', padding: Spacing.two, borderRadius: 8, alignItems: 'center' },
});
