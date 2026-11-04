import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  Animated,
  FlatList,
  ScrollView,
  StyleSheet,
  View,
  type FlatListProps,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTranslation } from 'react-i18next';

import { LoadingIndicator } from '@/components/loading-indicator';
import { useTheme } from '@/hooks/use-theme';

/**
 * Web pull-to-refresh.
 *
 * React Native Web's `RefreshControl` renders nothing, and the browser's own
 * pull-to-refresh never fires because the app keeps `body` from scrolling (the
 * scroll happens in inner containers). So the gesture is implemented here with
 * raw DOM listeners on the scroll node RNW exposes via `getScrollableNode()`:
 * a downward drag started at `scrollTop === 0` moves the content, and releasing
 * past a threshold calls `onRefresh`. `preventDefault` during the pull stops the
 * browser from scrolling/rubber-banding underneath it.
 *
 * This file is web-only by platform resolution; the native counterpart is
 * `refreshable.tsx`, which has no DOM access.
 */

/** Drag distance (px) that arms the refresh on release. */
const THRESHOLD = 64;
/** How far the content rests while the spinner is showing. */
const REST = 56;
/** Hard cap so the pull never drags the whole page off screen. */
const MAX = 96;
/** Finger travel is damped so the indicator trails the gesture. */
const DAMPING = 0.5;
/** The scroll node appears after mount; give up after ~1s instead of looping. */
const MAX_NODE_RETRIES = 20;

type ScrollableRef = { getScrollableNode?: () => HTMLElement | null };

/**
 * The pull gesture, shared by both containers. `getNode` returns the element
 * whose `scrollTop` guards the gesture (a stable ref-method).
 */
function usePullToRefresh(
  getNode: () => HTMLElement | null,
  refreshing: boolean,
  onRefresh: () => void | Promise<void>,
) {
  const [pull] = useState(() => new Animated.Value(0));
  const [active, setActive] = useState(false);
  // Animated values are write-only from the public API; mirror the number so
  // the release handler can decide without reaching into private internals.
  const pullValue = useRef(0);
  const startY = useRef<number | null>(null);
  const pulling = useRef(false);
  const refreshingRef = useRef(refreshing);
  const getNodeRef = useRef(getNode);
  const onRefreshRef = useRef(onRefresh);

  // Keep the latest callbacks without re-attaching the listeners.
  useEffect(() => {
    getNodeRef.current = getNode;
    onRefreshRef.current = onRefresh;
  });

  useEffect(() => {
    let node: HTMLElement | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;

    const setPull = (value: number) => {
      pullValue.current = value;
      setActive(value > 0);
      pull.setValue(value);
    };
    const animateTo = (value: number, duration: number) => {
      setActive(value > 0);
      Animated.timing(pull, { toValue: value, duration, useNativeDriver: false }).start();
    };

    const onStart = (ev: TouchEvent) => {
      if (refreshingRef.current || !node) return;
      startY.current = node.scrollTop <= 0 ? ev.touches[0].clientY : null;
      pulling.current = false;
    };
    const onMove = (ev: TouchEvent) => {
      if (startY.current == null || refreshingRef.current || !node) return;
      const dy = ev.touches[0].clientY - startY.current;
      if (dy <= 0) {
        if (pulling.current) {
          pulling.current = false;
          setPull(0);
        }
        return;
      }
      // The content may have scrolled between touchstart and now.
      if (node.scrollTop > 0) {
        startY.current = null;
        return;
      }
      pulling.current = true;
      // Keep the browser from scrolling while we own the gesture.
      ev.preventDefault();
      setPull(Math.min(MAX, dy * DAMPING));
    };
    const onEnd = () => {
      if (startY.current == null) return;
      startY.current = null;
      if (!pulling.current) return;
      pulling.current = false;
      if (pullValue.current >= THRESHOLD) {
        animateTo(REST, 120);
        void onRefreshRef.current();
      } else {
        animateTo(0, 150);
      }
    };

    const attach = () => {
      node = getNodeRef.current();
      if (!node) {
        if (attempts++ < MAX_NODE_RETRIES) retry = setTimeout(attach, 50);
        return;
      }
      node.addEventListener('touchstart', onStart, { passive: true });
      node.addEventListener('touchmove', onMove, { passive: false });
      node.addEventListener('touchend', onEnd);
      node.addEventListener('touchcancel', onEnd);
    };
    attach();

    return () => {
      if (retry) clearTimeout(retry);
      if (!node) return;
      node.removeEventListener('touchstart', onStart);
      node.removeEventListener('touchmove', onMove);
      node.removeEventListener('touchend', onEnd);
      node.removeEventListener('touchcancel', onEnd);
    };
  }, [pull]);

  // Collapse the indicator once the refresh finishes; keep the latest value in
  // a ref so the DOM touch handlers (attached once) can read it.
  useEffect(() => {
    refreshingRef.current = refreshing;
    // The gesture lives in imperative DOM listeners; mirroring the async
    // refresh flag is how the spinner leaves the DOM when the caller settles.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- external DOM gesture sync
    setActive(refreshing);
    if (refreshing) return;
    Animated.timing(pull, { toValue: 0, duration: 180, useNativeDriver: false }).start();
  }, [refreshing, pull]);

  const opacity = pull.interpolate({
    inputRange: [0, THRESHOLD],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  return { pull, opacity, active };
}

/** Stable `getNode` for a ref exposing RNW's `getScrollableNode()`. */
function useScrollableNode(ref: RefObject<unknown>): () => HTMLElement | null {
  return useCallback(
    () => (ref.current as ScrollableRef | null)?.getScrollableNode?.() ?? null,
    [ref],
  );
}

/** The indicator plus the content offset applied by the current pull. */
function PullSurface({
  pull,
  opacity,
  active,
  style,
  children,
}: {
  pull: Animated.Value;
  opacity: Animated.AnimatedInterpolation<number>;
  active: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  return (
    <View style={[styles.root, style]}>
      <Animated.View style={[styles.indicator, styles.noTouch, { opacity }]}>
        {active ? (
          <LoadingIndicator label={t('common.loading')} color={theme.primary} />
        ) : null}
      </Animated.View>
      <Animated.View style={[styles.fill, { transform: [{ translateY: pull }] }]}>
        {children}
      </Animated.View>
    </View>
  );
}

export type RefreshableScrollViewProps = ScrollViewProps & {
  refreshing: boolean;
  onRefresh: () => void | Promise<void>;
  scrollRef?: RefObject<ScrollView | null>;
};

export function RefreshableScrollView({
  refreshing,
  onRefresh,
  children,
  style,
  scrollRef,
  ...props
}: RefreshableScrollViewProps) {
  const innerRef = useRef<ScrollView>(null);
  const activeRef = scrollRef ?? innerRef;
  const getNode = useScrollableNode(activeRef);
  const { pull, opacity, active } = usePullToRefresh(getNode, refreshing, onRefresh);

  return (
    <PullSurface pull={pull} opacity={opacity} active={active} style={style}>
      <ScrollView ref={activeRef} {...props}>
        {children}
      </ScrollView>
    </PullSurface>
  );
}

export type RefreshableFlatListProps<ItemT> = FlatListProps<ItemT> & {
  refreshing: boolean;
  onRefresh: () => void | Promise<void>;
};

export function RefreshableFlatList<ItemT>({
  refreshing,
  onRefresh,
  style,
  ...props
}: RefreshableFlatListProps<ItemT>) {
  const ref = useRef<FlatList<ItemT>>(null);
  const getNode = useScrollableNode(ref);
  const { pull, opacity, active } = usePullToRefresh(getNode, refreshing, onRefresh);

  return (
    <PullSurface pull={pull} opacity={opacity} active={active} style={style}>
      <FlatList ref={ref} {...props} />
    </PullSurface>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: 'hidden' },
  fill: { flex: 1 },
  indicator: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: REST,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  noTouch: { pointerEvents: 'none' },
});
