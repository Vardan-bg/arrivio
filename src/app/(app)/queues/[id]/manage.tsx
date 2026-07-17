import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, SafeAreaView, ScrollView, StyleSheet } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import { LocationPicker } from '@/components/location-picker';
import { PickerModal } from '@/components/picker-modal';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { TimeInput } from '@/components/time-input';
import { Spacing, MaxContentWidth } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useTheme } from '@/hooks/use-theme';
import { getQueueOperators, inviteOperator, setOperatorAssignments, removeOperator } from '@/lib/api/operators';
import { getQueueById, updateQueue } from '@/lib/api/queues';
import { QUEUE_CATEGORIES } from '@/lib/constants/categories';
import { COUNTRIES, getCountry } from '@/lib/constants/countries';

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
  return (
    <ThemedView type="backgroundElement" style={styles.section}>
      <Pressable onPress={() => setOpen(!open)} style={styles.sectionHeader}>
        <ThemedText type="subtitle">{title}</ThemedText>
        <ThemedText>{open ? '▲' : '▼'}</ThemedText>
      </Pressable>
      {open && <ThemedView style={styles.sectionBody}>{children}</ThemedView>}
    </ThemedView>
  );
}

export default function QueueManageScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, profile, activeView } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Queue fields
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [capacity, setCapacity] = useState('');
  const [status, setStatus] = useState<'active' | 'paused' | 'closed'>('active');
  const [category, setCategory] = useState('other');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [countryCode, setCountryCode] = useState('');
  const [postcode, setPostcode] = useState('');
  const [stateRegion, setStateRegion] = useState('');
  const [country, setCountry] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [verifMethod, setVerifMethod] = useState<'none' | 'qr' | 'geolocation' | 'otp'>('none');
  const [slotDuration, setSlotDuration] = useState('30');
  const [mode, setMode] = useState<string>('queue');
  const [workingHours, setWorkingHours] = useState<Record<DayKey, DayHours>>(DEFAULT_WH);

  // Operators
  const [operators, setOperators] = useState<Awaited<ReturnType<typeof getQueueOperators>>>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteAssignments, setInviteAssignments] = useState<string[]>([]);
  const [editOpId, setEditOpId] = useState<string | null>(null);
  const [editAssignments, setEditAssignments] = useState<string[]>([]);
  const [inviteResult, setInviteResult] = useState<string | null>(null);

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

  function buildWorkingHoursJson(): Record<string, unknown> {
    const wh: Record<string, unknown> = {};
    for (const d of DAYS) {
      wh[d.key] = { enabled: workingHours[d.key].enabled, start: workingHours[d.key].start, end: workingHours[d.key].end };
    }
    return wh;
  }

  function toggleDay(key: DayKey) {
    setWorkingHours((prev) => ({ ...prev, [key]: { ...prev[key], enabled: !prev[key].enabled } }));
  }

  function updateDayTime(key: DayKey, field: 'start' | 'end', val: string) {
    setWorkingHours((prev) => ({ ...prev, [key]: { ...prev[key], [field]: val } }));
  }

  function handleLocationSelect(lat: number, lng: number, addr: { address: string; city: string; postcode: string; stateRegion: string; country: string; countryCode: string }) {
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

  useFocusEffect(
    useCallback(() => {
      if (!id || !user) return;
      setLoading(true);
      Promise.all([
        getQueueById(id),
        getQueueOperators(id),
      ]).then(([q, ops]) => {
        if (q) {
          setName(q.name);
          setDescription(q.description ?? '');
          setCapacity(q.capacity ? String(q.capacity) : '');
          setStatus(q.status as 'active' | 'paused' | 'closed');
          setCategory(q.category ?? 'other');
          setAddress(q.address ?? '');
          setCity(q.city ?? '');
          setCountryCode(q.country_code ?? '');
          setCountry(q.country ?? '');
          setLatitude(q.latitude ? String(q.latitude) : '');
          setLongitude(q.longitude ? String(q.longitude) : '');
          setVerifMethod((q.verification_method as any) ?? 'none');
          setSlotDuration('');
          setMode(q.mode);

          if (q.working_hours && typeof q.working_hours === 'object' && !Array.isArray(q.working_hours)) {
            const wh = q.working_hours as Record<string, { enabled: boolean; start: string; end: string }>;
            setWorkingHours((prev) => {
              const next = { ...prev };
              for (const d of DAYS) {
                if (wh[d.key]) next[d.key] = { ...next[d.key], ...wh[d.key] };
              }
              return next;
            });
          }
        }
        setOperators(ops);
        setLoading(false);
      });
    }, [id, user]),
  );

  async function handleInvite() {
    if (!id || !inviteEmail.trim()) return;
    const result = await inviteOperator(id, inviteEmail.trim(), inviteAssignments);
    if (result === 'ok') {
      setInviteEmail('');
      setInviteAssignments([]);
      setInviteResult(null);
      const ops = await getQueueOperators(id);
      setOperators(ops);
    } else {
      setInviteResult(result === 'not_found' ? t('queue.manage.inviteNotFound') : t('queue.manage.inviteAlreadyOp'));
    }
  }

  async function handleEditAssignments(opId: string) {
    if (!id) return;
    await setOperatorAssignments(id, opId, editAssignments);
    setEditOpId(null);
    const ops = await getQueueOperators(id);
    setOperators(ops);
  }

  async function handleRemoveOperator(opId: string) {
    await removeOperator(opId);
    setOperators((prev) => prev.filter((o) => o.id !== opId));
  }

  function toggleAssignment(
    val: string,
    list: string[],
    setter: (v: string[]) => void,
  ) {
    setter(list.includes(val) ? list.filter((a) => a !== val) : [...list, val]);
  }

  async function handleSave() {
    if (!id || !name.trim()) { setError(t('queue.errNoName')); return; }
    setSaving(true);
    setError(null);
    const wh = buildWorkingHoursJson();
    const queue = await updateQueue(id, {
      name: name.trim(),
      description: description.trim() || null,
      capacity: capacity ? parseInt(capacity, 10) : null,
      status,
      category: category || 'other',
      address: address.trim(),
      city: city.trim(),
      postcode: postcode.trim() || null,
      state_region: stateRegion.trim() || null,
      country: country.trim(),
      country_code: countryCode || null,
      latitude: latitude ? parseFloat(latitude) : null,
      longitude: longitude ? parseFloat(longitude) : null,
      verification_method: verifMethod,
      working_hours: wh as any,
    });
    if (!queue) setError(t('common.error'));
    setSaving(false);
  }



  const sections = (
    <>
      <CollapsibleSection title={t('queue.basicInfo')} defaultOpen>
        <ThemedText type="small">{t('queue.name')}</ThemedText>
        <ThemedInput value={name} onChangeText={setName} />

        <ThemedText type="small">{t('queue.description')}</ThemedText>
        <ThemedInput value={description} onChangeText={setDescription} multiline />

        <ThemedText type="small">{t('queue.capacity')}</ThemedText>
        <ThemedInput value={capacity} onChangeText={setCapacity} keyboardType="number-pad" />

        <ThemedText type="small">{t('queue.statusName.active')}</ThemedText>
        <ThemedView style={{ flexDirection: 'row', gap: Spacing.two }}>
          {(['active', 'paused', 'closed'] as const).map((s) => (
            <Pressable
              key={s}
              style={[styles.chip, status === s && { backgroundColor: theme.backgroundSelected }]}
              onPress={() => setStatus(s)}
            >
              <ThemedText>{t(`queue.statusName.${s}`)}</ThemedText>
            </Pressable>
          ))}
        </ThemedView>
      </CollapsibleSection>

      <CollapsibleSection title={t('queue.location')}>
        <ThemedText type="small">{t('queue.address')}</ThemedText>
        <ThemedInput value={address} onChangeText={setAddress} />

        <ThemedView style={styles.row}>
          <ThemedView style={styles.half}>
            <ThemedText type="small">{t('queue.country')}</ThemedText>
                <PickerModal
                  value={countryCode}
                  options={countryOptions}
                  onSelect={(code) => { setCountryCode(code); setCity(''); const c = countryOptions.find((x) => x.value === code); if (c) setCountry(c.label); }}
                  placeholder={t('queue.selectCountry')}
                />
          </ThemedView>
          <ThemedView style={styles.half}>
            <ThemedText type="small">{t('queue.postcode')}</ThemedText>
            <ThemedInput value={postcode} onChangeText={setPostcode} />
          </ThemedView>
        </ThemedView>

        <ThemedView style={styles.row}>
          <ThemedView style={styles.half}>
            <ThemedText type="small">{t('queue.city')}</ThemedText>
            <PickerModal
              value={city}
              options={cityOptions.map((c) => ({ label: c, value: c }))}
              onSelect={setCity}
              placeholder={t('queue.selectCity')}
            />
          </ThemedView>
          <ThemedView style={styles.half}>
            <ThemedText type="small">{t('queue.stateRegion')}</ThemedText>
            <ThemedInput value={stateRegion} onChangeText={setStateRegion} />
          </ThemedView>
        </ThemedView>

        <LocationPicker onLocationSelect={handleLocationSelect} />
      </CollapsibleSection>

      <CollapsibleSection title={t('queue.workingHours')}>
        {DAYS.map((d) => (
          <ThemedView key={d.key} style={styles.dayRow}>
            <Pressable
              style={[styles.dayToggle, { backgroundColor: workingHours[d.key].enabled ? theme.backgroundSelected : theme.backgroundElement }]}
              onPress={() => toggleDay(d.key)}
            >
              <ThemedText>{t(d.labelKey)}</ThemedText>
            </Pressable>
            {workingHours[d.key].enabled && (
              <ThemedView style={styles.timeRow}>
                <TimeInput value={workingHours[d.key].start} onChange={(v) => updateDayTime(d.key, 'start', v)} />
                <ThemedText> – </ThemedText>
                <TimeInput value={workingHours[d.key].end} onChange={(v) => updateDayTime(d.key, 'end', v)} />
              </ThemedView>
            )}
          </ThemedView>
        ))}
      </CollapsibleSection>

      {mode === 'booking' && (
        <CollapsibleSection title={t('queue.slotConfig')}>
          <ThemedText type="small">{t('queue.slotDuration')}</ThemedText>
          <ThemedInput value={slotDuration} onChangeText={setSlotDuration} keyboardType="number-pad" />
        </CollapsibleSection>
      )}

      <CollapsibleSection title={t('queue.verification')}>
        <ThemedView style={{ gap: Spacing.one }}>
          {(['none', 'qr', 'geolocation', 'otp'] as const).map((m) => (
            <Pressable
              key={m}
              style={[styles.chip, verifMethod === m && { backgroundColor: theme.backgroundSelected }]}
              onPress={() => setVerifMethod(m)}
            >
              <ThemedText>{t(`queue.verif${m === 'geolocation' ? 'Geo' : m.charAt(0).toUpperCase() + m.slice(1)}`)}</ThemedText>
            </Pressable>
          ))}
        </ThemedView>
      </CollapsibleSection>

      <CollapsibleSection title={t('queue.categoryLabel')}>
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
      </CollapsibleSection>

      <CollapsibleSection title={t('queue.manage.sectionOperators')}>
        {operators.map((op) => (
          <ThemedView key={op.id} style={{ gap: Spacing.one, marginBottom: Spacing.two }}>
            <ThemedView style={styles.row}>
              <ThemedText style={{ flex: 1 }}>
                {(op.profile?.first_name ?? '') + ' ' + (op.profile?.last_name ?? '')}
              </ThemedText>
              <Pressable onPress={() => { setEditOpId(op.operator_id); setEditAssignments([...op.assignments]); }}>
                <ThemedText style={{ color: theme.textSecondary }}>{t('queue.manage.editAssignments')}</ThemedText>
              </Pressable>
              <Pressable onPress={() => handleRemoveOperator(op.id)}>
                <ThemedText style={{ color: 'red' }}>{t('common.remove')}</ThemedText>
              </Pressable>
            </ThemedView>
            <ThemedView style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
              {op.assignments.map((a) => {
                const cat = QUEUE_CATEGORIES.find((c) => c.value === a);
                return (
                  <ThemedView key={a} style={[styles.assignmentChip, cat && { borderColor: cat.color, borderWidth: 1 }]}>
                    <ThemedText type="small">{cat ? t(cat.labelKey) : a}</ThemedText>
                  </ThemedView>
                );
              })}
            </ThemedView>
            {editOpId === op.operator_id && (
              <ThemedView style={{ gap: Spacing.one }}>
                <ThemedText type="small">{t('queue.manage.assignments')}</ThemedText>
                <ThemedView style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one }}>
                  {QUEUE_CATEGORIES.map((cat) => (
                    <Pressable
                      key={cat.value}
                      style={[styles.chip, { borderColor: cat.color }, editAssignments.includes(cat.value) && { backgroundColor: cat.color }]}
                      onPress={() => toggleAssignment(cat.value, editAssignments, setEditAssignments)}
                    >
                      <ThemedText style={editAssignments.includes(cat.value) ? { color: '#fff' } : {}}>
                        {t(cat.labelKey)}
                      </ThemedText>
                    </Pressable>
                  ))}
                </ThemedView>
                <Pressable
                  style={[styles.smallBtn, { alignSelf: 'flex-start' }]}
                  onPress={() => handleEditAssignments(op.operator_id)}
                >
                  <ThemedText style={styles.btnText}>{t('common.save')}</ThemedText>
                </Pressable>
              </ThemedView>
            )}
          </ThemedView>
        ))}

        <ThemedView style={{ gap: Spacing.one, marginTop: Spacing.two }}>
          <ThemedText type="small">{t('queue.manage.inviteOperators')}</ThemedText>
          <ThemedInput value={inviteEmail} onChangeText={setInviteEmail} placeholder={t('queue.manage.emailPlaceholder')} keyboardType="email-address" />
          <ThemedText type="small">{t('queue.manage.assignments')}</ThemedText>
          <ThemedView style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one }}>
            {QUEUE_CATEGORIES.map((cat) => (
              <Pressable
                key={cat.value}
                style={[styles.chip, { borderColor: cat.color }, inviteAssignments.includes(cat.value) && { backgroundColor: cat.color }]}
                onPress={() => toggleAssignment(cat.value, inviteAssignments, setInviteAssignments)}
              >
                <ThemedText style={inviteAssignments.includes(cat.value) ? { color: '#fff' } : {}}>
                  {t(cat.labelKey)}
                </ThemedText>
              </Pressable>
            ))}
          </ThemedView>
          {inviteResult && <ThemedText type="small" style={{ color: 'red' }}>{inviteResult}</ThemedText>}
          <Pressable style={[styles.smallBtn, { alignSelf: 'flex-start' }]} onPress={handleInvite}>
            <ThemedText style={styles.btnText}>{t('queue.manage.inviteBtn')}</ThemedText>
          </Pressable>
        </ThemedView>
      </CollapsibleSection>
    </>
  );

  if (loading) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  const canManage = activeView === 'owner' || profile?.is_queue_owner;
  if (!canManage) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
        <ThemedView style={styles.center}><ThemedText>{t('common.notFound')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ title: t('queue.manage.title') }} />

      <Pressable style={styles.backBtn} onPress={() => router.back()}>
        <ThemedText>{t('common.back')}</ThemedText>
      </Pressable>

      <ScrollView contentContainerStyle={[styles.scroll, { maxWidth: MaxContentWidth }]}>
        {error && <ThemedText style={{ color: 'red', textAlign: 'center' }}>{error}</ThemedText>}

        {sections}

        <Pressable style={[styles.primaryBtn, saving && styles.disabledBtn]} onPress={handleSave} disabled={saving}>
          <ThemedText style={styles.btnText}>
            {saving ? t('common.loading') : t('common.save')}
          </ThemedText>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  categoryChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20, borderWidth: 1, borderColor: '#ccc' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: Spacing.three, gap: Spacing.three, alignSelf: 'center', width: '100%' },
  backBtn: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  section: { borderRadius: 12, overflow: 'hidden' },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: Spacing.three,
  },
  sectionBody: { padding: Spacing.three, paddingTop: 0, gap: Spacing.two },
  row: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center' },
  half: { flex: 1 },
  dayRow: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center', paddingVertical: Spacing.one },
  dayToggle: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.one, borderRadius: 6 },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  chip: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.one, borderRadius: 20, borderWidth: 1, borderColor: '#ccc' },
  assignmentChip: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 10, borderColor: '#ccc' },
  smallBtn: { backgroundColor: '#333', paddingHorizontal: Spacing.three, paddingVertical: Spacing.one, borderRadius: 6 },
  btnText: { color: '#fff', fontWeight: '600' },
  primaryBtn: { backgroundColor: '#333', padding: Spacing.three, borderRadius: 8, alignItems: 'center' },
  disabledBtn: { opacity: 0.4 },
});
