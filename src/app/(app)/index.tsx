import { Redirect } from 'expo-router';
import { useAuth } from '@/contexts/auth';

export default function AppIndex() {
  const { activeView } = useAuth();
  return <Redirect href={`/(app)/${activeView}` as any} />;
}
