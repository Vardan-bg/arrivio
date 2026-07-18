import { Redirect } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useAuth } from '@/contexts/auth';

export default function AppIndex() {
  const { activeView, isLoading, profile, user } = useAuth();

  const profileReady = !!profile && !!user && profile.id === user.id;

  if (isLoading || !profileReady) {
    return (
      <ThemedView style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ThemedText>...</ThemedText>
      </ThemedView>
    );
  }

  return <Redirect href={`/(app)/${activeView}` as any} />;
}
