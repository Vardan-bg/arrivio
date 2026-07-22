import { Stack } from 'expo-router';

export default function AuthLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="sign-in" />
      <Stack.Screen name="sign-up" />
      <Stack.Screen name="monitor/[id]/sign-in" options={{ title: 'Monitor Sign In', headerShown: true }} />
    </Stack>
  );
}
