import { Redirect } from 'expo-router';
import { useAuth } from '@/contexts/auth';

type RequireProps = { role: 'owner' | 'operator'; children: React.ReactNode };

export function RequireRole({ role, children }: RequireProps) {
  const { profile, user, isLoading } = useAuth();
  if (isLoading) return null;
  if (!user) return <Redirect href={'/(auth)/sign-in' as any} />;
  if (!profile) return null;
  const allowed =
    role === 'owner' ? !!profile?.is_queue_owner : !!profile?.is_operator;
  if (!allowed) return <Redirect href={'/(app)/user' as any} />;
  return <>{children}</>;
}
