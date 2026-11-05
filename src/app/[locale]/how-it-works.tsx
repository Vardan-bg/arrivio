import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { router, useLocalSearchParams } from 'expo-router';
import { PublicShell } from '@/components/public/public-shell';
import { PublicLink } from '@/components/public-link';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/button';
import { LaunchActions, LaunchCard } from '@/components/launch-layout';
import { ProcessGuide } from '@/components/process-guide';
import { SeoHead } from '@/components/seo-head';
import { generateSeo } from '@/lib/seo/generator';
import { availableLocales } from '@/lib/seo/available-locales';
import { lhref } from '@/lib/i18n/href';
import { useAuth } from '@/contexts/auth';

export default function HowItWorksScreen() {
  const { t } = useTranslation();
  const { locale = 'en' } = useLocalSearchParams<{ locale: string }>();
  const [mode, setMode] = useState('booking');
  const { user, profile, enableOwnerRole } = useAuth();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true);
    setError(false);
    try {
      if (!profile?.is_queue_owner) {
        const result = await enableOwnerRole();
        if (result.error) throw result.error;
      }
      router.push(lhref('/queues/create', locale) as never);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <PublicShell title={t('launch.how')} description={t('launch.intro')}>
      <SeoHead
        meta={generateSeo({
          entity: {
            kind: 'static',
            path: '/how-it-works',
            name: t('launch.how'),
            description: t('launch.intro'),
          },
          locale,
          availableLocales: availableLocales(),
        })}
      />
      <LaunchActions>
        {['booking', 'attendance'].map((value) => (
          <Button
            key={value}
            title={t(`launch.mode.${value}`)}
            variant="secondary"
            accessibilityRole="radio"
            accessibilityState={{ checked: mode === value }}
            onPress={() => setMode(value)}
          />
        ))}
      </LaunchActions>
      <ThemedText>{t(`launch.flow.${mode}`)}</ThemedText>
      {['organizer', 'visitor', 'staff', 'terminal', 'display']
        .filter((kind) => mode !== 'attendance' || kind !== 'display')
        .map((kind) => (
          <LaunchCard key={kind} title={t(`launch.roles.${kind}.title`)}>
            <ThemedText>{t(`launch.roles.${kind}.body`)}</ThemedText>
          </LaunchCard>
        ))}
      <ThemedText>{t('launch.optionalEquipment')}</ThemedText>
      <ProcessGuide key={mode} mode={mode} />
      {error ? <ThemedText accessibilityRole="alert">{t('common.error')}</ThemedText> : null}
      {user ? (
        <Button title={t('queue.form.createTitle')} loading={busy}
          href={profile?.is_queue_owner ? lhref('/queues/create', locale) : undefined}
          onPress={profile?.is_queue_owner ? undefined : () => void create()} />
      ) : (
        <PublicLink href={lhref('/owner/register', locale)} label={t('queue.form.createTitle')}>
          <ThemedText type="linkPrimary">{t('queue.form.createTitle')}</ThemedText>
        </PublicLink>
      )}
      <PublicLink href={lhref('/features', locale)} label={t('features.title')}>
        <ThemedText type="linkPrimary">{t('features.title')}</ThemedText>
      </PublicLink>
    </PublicShell>
  );
}
