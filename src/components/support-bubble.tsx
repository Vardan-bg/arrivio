import { View } from 'react-native';
import { usePathname } from 'expo-router';
import { supportEnabledOnRoute } from '@/lib/support-route';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SupportButton } from '@/components/support-button';

/** Native SDKs provide the chat screen; the app owns the persistent launcher. */
export function SupportBubble() {
  const insets = useSafeAreaInsets();
  const enabled = supportEnabledOnRoute(usePathname());
  if (!enabled) return null;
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
