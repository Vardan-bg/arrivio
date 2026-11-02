import { View } from 'react-native';
import { usePathname } from 'expo-router';
import { supportEnabledOnRoute } from '@/lib/support-route';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SupportButton } from '@/components/support-button';
import { useBottomTabsVisible } from '@/hooks/use-bottom-tabs-visible';
import { BOTTOM_TABS_HEIGHT } from '@/lib/app-tabs';

/** Native SDKs provide the chat screen; the app owns the persistent launcher. */
export function SupportBubble() {
  const insets = useSafeAreaInsets();
  const tabsVisible = useBottomTabsVisible();
  const enabled = supportEnabledOnRoute(usePathname());
  if (!enabled) return null;
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        right: Math.max(insets.right, 16),
        // Keep the launcher clear of the bottom tabs; otherwise it covers the
        // last tab on phones.
        bottom: insets.bottom + 24 + (tabsVisible ? BOTTOM_TABS_HEIGHT : 0),
        zIndex: 1000,
      }}
    >
      <SupportButton />
    </View>
  );
}
