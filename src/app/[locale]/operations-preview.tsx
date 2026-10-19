import { useMemo } from 'react';
import { Redirect, Stack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { OperationsRoom } from '@/components/operations-room';
import { NoIndexHead } from '@/components/no-index-head';
import { operationsPreview } from '@/lib/operations-preview';
import { lhref } from '@/lib/i18n/href';

/** Development-only sample view. Production redirects to home; contains no real customer data. */
export default function OperationsPreviewScreen() {
  const model = useMemo(() => operationsPreview(), []);
  if (!__DEV__) {
    return (
      <>
        <NoIndexHead />
        <Redirect href={lhref('') as never} />
      </>
    );
  }
  return (
    <SafeAreaView edges={['left', 'right', 'bottom']} style={{ flex: 1 }}>
      <NoIndexHead />
      <Stack.Screen options={{ title: 'Operations Room · Preview' }} />
      <OperationsRoom model={model} queueId="sample" sample />
    </SafeAreaView>
  );
}
