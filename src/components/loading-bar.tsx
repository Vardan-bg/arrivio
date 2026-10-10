import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { subscribeNetActivity } from '@/lib/net-activity';

const SHOW_DELAY_MS = 150;
const BAR_HEIGHT = 3;
const BAR_FRACTION = 0.35;

/**
 * Thin indeterminate progress line pinned to the top of the app. It is driven
 * by the in-flight request counter (`apiFetch`), so it covers every navigation
 * that waits on the backend without each screen wiring its own spinner. Shown
 * only if a request is still running after a short delay, so fast calls don't
 * flash.
 */
export function LoadingBar() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const [visible, setVisible] = useState(false);
  const [slide] = useState(() => new Animated.Value(0));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let shown = false;
    const unsubscribe = subscribeNetActivity((active) => {
      if (active > 0) {
        if (!timer && !shown) {
          timer = setTimeout(() => {
            timer = null;
            if (shown) return;
            shown = true;
            setVisible(true);
          }, SHOW_DELAY_MS);
        }
        return;
      }
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      shown = false;
      setVisible(false);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!visible) {
      slide.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(slide, {
        toValue: 1,
        duration: 900,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [visible, slide]);

  if (!visible) return null;

  const barWidth = Math.max(width * BAR_FRACTION, 96);
  const translateX = slide.interpolate({
    inputRange: [0, 1],
    outputRange: [-barWidth, width],
  });

  return (
        <View style={[styles.track, { pointerEvents: 'none' }]}>
      <Animated.View
        testID="loading-bar"
        style={[
          styles.bar,
          { width: barWidth, backgroundColor: theme.primary, transform: [{ translateX }] },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { position: 'absolute', top: 0, left: 0, right: 0, height: BAR_HEIGHT, zIndex: 1000 },
  bar: { height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2 },
});
