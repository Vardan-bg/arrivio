import { useTranslation } from 'react-i18next';

import { AuthSwitch } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { useAuth } from '@/contexts/auth';
import { dashboardForRole } from '@/lib/role-dashboards';
import { lhref } from '@/lib/i18n/href';

/**
 * What an auth screen shows when the visitor is already signed in. Roles are
 * additive on one account, but the action lives inside the app (settings menu →
 * Add business tools), so the auth card only explains it and offers the matching
 * dashboard. No logout or second account.
 */
export function SignedInPanel({ business }: { business: boolean }) {
  const { t } = useTranslation();
  const { user, profile, switchView, signOut } = useAuth();

  if (!user) return null;
  const isOwner = profile?.is_queue_owner === true;
  const who = user.email ?? profile?.first_name ?? t('auth.yourAccount');

  function openView(role: 'owner' | 'user') {
    switchView(role);
  }

  return (
    <>
      <ThemedText type="small">{t('auth.signedInAs', { who })}</ThemedText>

      {business && !isOwner ? (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            {t('auth.businessInsideApp')}
          </ThemedText>
          <Button title={t('auth.openApp')} href={dashboardForRole("user")} replace onPress={() => openView('user')} fullWidth />
        </>
      ) : (
        <Button
          title={business ? t('auth.openBusiness') : t('auth.openApp')}
          href={dashboardForRole(business && isOwner ? 'owner' : 'user')}
          replace
          onPress={() => openView(business && isOwner ? 'owner' : 'user')}
          fullWidth
        />
      )}

      <AuthSwitch
        question={t('auth.notYou')}
        action={{
          label: t('auth.useAnotherAccount'),
          onPress: () => void signOut(lhref(business ? '/owner/sign-in' : '/sign-in')),
        }}
      />
    </>
  );
}
