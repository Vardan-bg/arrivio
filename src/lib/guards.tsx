import { lhref } from '@/lib/i18n/href';
import { Redirect } from 'expo-router';
import { useAuth } from '@/contexts/auth';

type RequireProps = { role: 'owner' | 'operator' | 'authenticated'; children: React.ReactNode };

export function RequireRole({ role, children }: RequireProps) {
  const { profile, user, isLoading } = useAuth();
  if (isLoading) return null;
  if (!user) return <Redirect href={lhref('/sign-in') as any} />;
  if (role === 'authenticated') return <>{children}</>;
  if (!profile) return null;
  const allowed =
    role === 'owner' ? !!profile?.is_queue_owner : !!profile?.is_operator;
  if (!allowed) return <Redirect href={lhref('/') as any} />;
  return <>{children}</>;
}
