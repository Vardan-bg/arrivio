import { Fragment } from 'react';
import { Stack } from 'expo-router';

import { NoIndexHead } from '@/components/no-index-head';

export default function AuthLayout() {
  return (
    <Fragment>
      <NoIndexHead />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="sign-up" />
        <Stack.Screen name="oauth-callback" />
        <Stack.Screen name="forgot-password" />
        <Stack.Screen name="reset-password" />
        <Stack.Screen name="monitor/[id]/sign-in" options={{ title: 'Monitor Sign In', headerShown: true }} />
      </Stack>
    </Fragment>
  );
}
