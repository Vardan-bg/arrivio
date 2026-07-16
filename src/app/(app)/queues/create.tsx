import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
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

export default function CreateQueueScreen() {
  const { t } = useTranslation();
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

  async function handleCreate() {
    if (!user || !selectedOrgId || !mode || !name.trim()) return;
    setLoading(true);
    setError(null);
    const { error: err } = await createQueue({
      organization_id: selectedOrgId,
      owner_id: user.id,
      name: name.trim(),
      description: description.trim() || null,
      mode,
      status: 'active',
      capacity: capacity ? parseInt(capacity, 10) : null,
      verification_method: verifMethod,
      working_hours: {},
    }).then((r) => ({ error: r ? null : new Error('Failed to create queue'), data: r }));
    if (err) setError(err.message);
    else router.back();
    setLoading(false);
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
                    style={[styles.card, selectedOrgId === item.id && styles.cardSelected]}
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
                style={[styles.card, mode === m.value && styles.cardSelected]}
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
          <ThemedView style={styles.step}>
            <ThemedText type="title">{t('queue.basicInfo')}</ThemedText>
            <ThemedInput
              placeholder={t('queue.name')}
              value={name}
              onChangeText={setName}
            />
            <ThemedInput
              placeholder={t('queue.description')}
              value={description}
              onChangeText={setDescription}
              multiline
            />
            {mode !== 'attendance' && (
              <ThemedInput
                placeholder={t('queue.capacity')}
                value={capacity}
                onChangeText={setCapacity}
                keyboardType="number-pad"
              />
            )}
            <ThemedView style={styles.navRow}>
              <Pressable style={styles.secondaryBtn} onPress={() => setStep(2)}>
                <ThemedText>{t('common.back')}</ThemedText>
              </Pressable>
              <Pressable style={styles.primaryBtn} onPress={() => setStep(4)}>
                <ThemedText style={styles.btnText}>{t('common.next')}</ThemedText>
              </Pressable>
            </ThemedView>
          </ThemedView>
        );

      case 4:
        return (
          <ThemedView style={styles.step}>
            <ThemedText type="title">{t('queue.verification')}</ThemedText>
            <ThemedText type="small">{t('queue.verifHint')}</ThemedText>
            {VERIF_METHODS.map((v) => (
              <Pressable
                key={v.value}
                style={[styles.card, verifMethod === v.value && styles.cardSelected]}
                onPress={() => setVerifMethod(v.value)}
              >
                <ThemedText>{t(v.labelKey)}</ThemedText>
              </Pressable>
            ))}
            <ThemedView style={styles.navRow}>
              <Pressable style={styles.secondaryBtn} onPress={() => setStep(3)}>
                <ThemedText>{t('common.back')}</ThemedText>
              </Pressable>
              <Pressable style={styles.primaryBtn} onPress={() => setStep(5)}>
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
  progress: { flexDirection: 'row', justifyContent: 'center', gap: Spacing.two, paddingVertical: Spacing.three },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#ccc' },
  dotActive: { backgroundColor: '#333' },
  step: { flex: 1, paddingHorizontal: Spacing.four, gap: Spacing.three },
  card: {
    padding: Spacing.three,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#ccc',
    gap: Spacing.one,
  },
  cardSelected: { borderColor: '#333', backgroundColor: '#f0f0f0' },
  primaryBtn: { backgroundColor: '#333', paddingHorizontal: Spacing.four, paddingVertical: Spacing.two, borderRadius: 8 },
  secondaryBtn: { paddingHorizontal: Spacing.four, paddingVertical: Spacing.two, borderRadius: 8, borderWidth: 1, borderColor: '#ccc' },
  btnText: { color: '#fff', fontWeight: '600' },
  navRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: Spacing.two },
  error: { color: 'red' },
  reviewItem: { gap: Spacing.half },
});
