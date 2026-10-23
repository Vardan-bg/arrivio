import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SupportButton } from '@/components/support-button';

/** Native SDKs provide the chat screen; the app owns the persistent launcher. */
export function SupportBubble() {
  const insets = useSafeAreaInsets();
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        right: Math.max(insets.right, 16),
        bottom: insets.bottom + 24,
        zIndex: 1000,
      }}
    >
      <SupportButton />
    </View>
  );
}
