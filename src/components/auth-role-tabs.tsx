import { useTranslation } from 'react-i18next';

import { AuthTabs } from '@/components/auth-screen';
import { lhref } from '@/lib/i18n/href';

/**
 * Role tabs on the auth cards. Sign-in switches between the personal and the
 * business entry points; sign-up switches between creating a customer account
 * and creating a business account. A tab press replaces the route (never stacks
 * history) and keeps the post-login redirect.
 */
export function AuthRoleTabs({
  mode,
  business,
  redirect,
}: {
  mode: 'sign-in' | 'sign-up';
  /** The caller's screen decides the role — no route introspection. */
  business: boolean;
  redirect?: string;
}) {
  const { t } = useTranslation();
  const suffix = redirect ? `?redirect=${encodeURIComponent(redirect)}` : '';

  return (
    <AuthTabs
      tabs={[
        {
          label: t('auth.tabPersonal'),
          active: !business,
          href: `${lhref(mode === 'sign-in' ? '/sign-in' : '/sign-up')}${suffix}`,
          replace: true,
        },
        {
          label: t('auth.tabBusiness'),
          active: business,
          href: `${lhref(mode === 'sign-in' ? '/owner/sign-in' : '/owner/register')}${suffix}`,
          replace: true,
        },
      ]}
    />
  );
}
