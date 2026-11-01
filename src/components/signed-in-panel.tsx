import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { router } from 'expo-router';

import { AuthSwitch } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { useAuth } from '@/contexts/auth';
import { authErrorMessage } from '@/lib/auth-utils';
import { dashboardForRole } from '@/lib/role-dashboards';
import { lhref } from '@/lib/i18n/href';

/**
 * What an auth screen shows when the visitor is already signed in. Roles are
 * additive on one account: a customer can add the business role here (the
 * backend creates the draft organization) and switch views without signing out
 * or creating a second account.
 */
export function SignedInPanel({ business }: { business: boolean }) {
  const { t } = useTranslation();
  const { user, profile, switchView, signOut, enableOwnerRole } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!user) return null;
  const isOwner = profile?.is_queue_owner === true;
  const who = user.email ?? profile?.first_name ?? t('auth.yourAccount');

  function openView(role: 'owner' | 'user') {
    switchView(role);
    router.replace(dashboardForRole(role) as never);
  }

  async function activate() {
    setBusy(true);
    setError(null);
    const result = await enableOwnerRole();
    setBusy(false);
    if (result.error) setError(authErrorMessage(result.error, t));
    else router.replace(dashboardForRole('owner') as never);
  }

  return (
    <>
      <ThemedText type="small">{t('auth.signedInAs', { who })}</ThemedText>

      {business && !isOwner ? (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            {t('auth.addBusinessToolsBody')}
          </ThemedText>
          {error ? (
            <ThemedText type="small" themeColor="danger">
              {error}
            </ThemedText>
          ) : null}
          <Button
            title={t('auth.addBusinessTools')}
            onPress={activate}
            loading={busy}
            disabled={busy}
            fullWidth
          />
        </>
      ) : (
        <Button
          title={business ? t('auth.openBusiness') : t('auth.openApp')}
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
