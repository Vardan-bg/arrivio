import { useEffect, useState } from 'react';
import { Animated, Easing, useAnimatedValue } from 'react-native';
import { usePathname } from 'expo-router';
import { requireOptionalNativeModule } from 'expo';
import { supportEnabledOnRoute } from '@/lib/support-route';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SupportButton } from '@/components/support-button';
import { useBottomTabsVisible } from '@/hooks/use-bottom-tabs-visible';
import { BOTTOM_TABS_HEIGHT } from '@/lib/app-tabs';

/** Half of the 56 px launcher; keeps exactly one half behind the screen edge. */
const PEEK_VISIBLE = 28;
const PEEK_DURATION_MS = 180;

type CrispChatEvents = {
  addListener: (
    event: 'onChatOpened' | 'onChatClosed',
    listener: () => void,
  ) => { remove: () => void };
};

/**
 * Native SDKs provide the chat screen; the app owns the persistent launcher.
 * The launcher rests half-hidden behind the right edge, slides out when tapped
 * and hides again when the chat closes.
 */
export function SupportBubble() {
  const insets = useSafeAreaInsets();
  const tabsVisible = useBottomTabsVisible();
  const enabled = supportEnabledOnRoute(usePathname());
  const edge = Math.max(insets.right, 16);
  const peekOffset = PEEK_VISIBLE + edge;
  const [peek, setPeek] = useState(true);
  const translateX = useAnimatedValue(peekOffset);

  useEffect(() => {
    Animated.timing(translateX, {
      toValue: peek ? peekOffset : 0,
      duration: PEEK_DURATION_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [peek, peekOffset, translateX]);

  useEffect(() => {
    // `requireOptionalNativeModule` returns null in Expo Go or a dev build that
    // predates the Crisp module, so the launcher stays usable without the SDK.
    const nativeEvents = requireOptionalNativeModule<CrispChatEvents>('ExpoCrispSdk');
    if (!nativeEvents?.addListener) return;
    const opened = nativeEvents.addListener('onChatOpened', () => setPeek(false));
    const closed = nativeEvents.addListener('onChatClosed', () => setPeek(true));
    return () => {
      opened.remove();
      closed.remove();
    };
  }, []);

  if (!enabled) return null;
  return (
    <Animated.View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        right: edge,
        // Keep the launcher clear of the bottom tabs; otherwise it covers the
        // last tab on phones.
        bottom: insets.bottom + 24 + (tabsVisible ? BOTTOM_TABS_HEIGHT : 0),
        zIndex: 1000,
        transform: [{ translateX }],
      }}
    >
      <SupportButton
        onPressStart={() => setPeek(false)}
        onPressDone={(opened) => {
          if (!opened) setPeek(true);
        }}
      />
    </Animated.View>
  );
}
