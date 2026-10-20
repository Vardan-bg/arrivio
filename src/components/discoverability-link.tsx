import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Button, type ButtonVariant } from '@/components/button';
import { useAuth } from '@/contexts/auth';
import { useLocale } from '@/contexts/locale';
import type { DiscoveryKind } from '@/lib/discoverability';
import { lhref } from '@/lib/i18n/href';

/** Internal pilot only. Organization subscription access is deferred to the backlog. */
export function DiscoverabilityLink({
  kind,
  id,
  variant = 'secondary',
}: {
  kind: DiscoveryKind;
  id: string;
  variant?: ButtonVariant;
}) {
  const { profile, isLoading } = useAuth();
  const { locale } = useLocale();
  const { t } = useTranslation();
  if (isLoading || !profile?.is_admin) return null;
  return (
    <Button
      title={t('discoverability.title')}
      variant={variant}
      onPress={() => router.push(lhref(`/discoverability/${kind}/${id}`, locale) as never)}
    />
  );
}
