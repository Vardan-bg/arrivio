import type { RefObject } from 'react';
import {
  FlatList,
  RefreshControl,
  ScrollView,
  type FlatListProps,
  type ScrollViewProps,
} from 'react-native';

import { useTheme } from '@/hooks/use-theme';

/**
 * Pull-to-refresh containers, wired per screen.
 *
 * Native renders the platform `RefreshControl`. Web cannot use it — React Native
 * Web's `RefreshControl` is a no-op and the browser's own pull-to-refresh is
 * suppressed by the app's fixed layout — so `refreshable.web.tsx` implements the
 * gesture over the raw scroll node. The platform split keeps that DOM code out
 * of the native bundle entirely.
 *
 * Pair `refreshing`/`onRefresh` with `useRefresh(load)`.
 */

export type RefreshableScrollViewProps = ScrollViewProps & {
  /** Show the spinner and ignore new gestures while a refresh is in flight. */
  refreshing: boolean;
  onRefresh: () => void | Promise<void>;
  /** Optional ref to the inner ScrollView (e.g. to scroll to top). */
  scrollRef?: RefObject<ScrollView | null>;
};

export function RefreshableScrollView({
  refreshing,
  onRefresh,
  scrollRef,
  ...props
}: RefreshableScrollViewProps) {
  const theme = useTheme();
  return (
    <ScrollView
      ref={scrollRef}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={theme.primary}
          colors={[theme.primary]}
        />
      }
      {...props}
    />
  );
}

export type RefreshableFlatListProps<ItemT> = FlatListProps<ItemT> & {
  /** Show the spinner and ignore new gestures while a refresh is in flight. */
  refreshing: boolean;
  onRefresh: () => void | Promise<void>;
};

export function RefreshableFlatList<ItemT>({
  refreshing,
  onRefresh,
  ...props
}: RefreshableFlatListProps<ItemT>) {
  const theme = useTheme();
  return (
    <FlatList
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={theme.primary}
          colors={[theme.primary]}
        />
      }
      {...props}
    />
  );
}
