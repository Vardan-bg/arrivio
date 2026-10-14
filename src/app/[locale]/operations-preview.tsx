import { useMemo } from 'react';
import { Redirect, Stack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { OperationsRoom } from '@/components/operations-room';
import { operationsPreview } from '@/lib/operations-preview';
import { lhref } from '@/lib/i18n/href';

/** Development-only sample view. Production redirects to home; contains no real customer data. */
export default function OperationsPreviewScreen() {
  const model = useMemo(() => operationsPreview(), []);
  if (!__DEV__) return <Redirect href={lhref('') as never} />;
  return (
    <SafeAreaView edges={['left', 'right', 'bottom']} style={{ flex: 1 }}>
      <Stack.Screen options={{ title: 'Operations Room · Preview' }} />
      <OperationsRoom model={model} queueId="sample" sample />
    </SafeAreaView>
  );
}
