import { useLayoutEffect, useRef, useState } from 'react';
import { PanResponder, View } from 'react-native';
import { useTheme } from '@/hooks/use-theme';

export const MIN_PREVIEW_ZOOM = 10;
export const MAX_PREVIEW_ZOOM = 150;
export type PreviewZoomSliderProps = {
  value: number;
  label: string;
  onChange: (value: number) => void;
};
export function clampPreviewZoom(value: number) {
  return Math.max(MIN_PREVIEW_ZOOM, Math.min(MAX_PREVIEW_ZOOM, Math.round(value)));
}

export function PreviewZoomSlider(props: PreviewZoomSliderProps) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const latest = useRef({ ...props, width });
  const start = useRef(0);
  useLayoutEffect(() => {
    latest.current = { ...props, width };
  }, [props, width]);
  // PanResponder stores callbacks; refs are read only later, during gestures.
  // eslint-disable-next-line react-hooks/refs
  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) => {
        const track = Math.max(1, latest.current.width - 20);
        start.current =
          MIN_PREVIEW_ZOOM +
          ((event.nativeEvent.locationX - 10) / track) * (MAX_PREVIEW_ZOOM - MIN_PREVIEW_ZOOM);
        latest.current.onChange(clampPreviewZoom(start.current));
      },
      onPanResponderMove: (_, gesture) => {
        const track = Math.max(1, latest.current.width - 20);
        latest.current.onChange(
          clampPreviewZoom(
            start.current + (gesture.dx / track) * (MAX_PREVIEW_ZOOM - MIN_PREVIEW_ZOOM),
          ),
        );
      },
    }),
  );
  const track = Math.max(0, width - 20);
  const fill = (track * (props.value - MIN_PREVIEW_ZOOM)) / (MAX_PREVIEW_ZOOM - MIN_PREVIEW_ZOOM);
  return (
    <View
      {...responder.panHandlers}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={props.label}
      accessibilityValue={{
        min: MIN_PREVIEW_ZOOM,
        max: MAX_PREVIEW_ZOOM,
        now: props.value,
        text: `${props.value}%`,
      }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => {
        const direction =
          event.nativeEvent.actionName === 'increment'
            ? 1
            : event.nativeEvent.actionName === 'decrement'
              ? -1
              : 0;
        if (direction) props.onChange(clampPreviewZoom(props.value + direction * 5));
      }}
      style={{ width: '100%', height: 44 }}
    >
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: 20,
          left: 10,
          right: 10,
          height: 4,
          borderRadius: 2,
          backgroundColor: theme.buttonBorder,
        }}
      />
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: 20,
          left: 10,
          width: fill,
          height: 4,
          borderRadius: 2,
          backgroundColor: theme.primary,
        }}
      />
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: 14,
          left: 2 + fill,
          width: 16,
          height: 16,
          borderRadius: 8,
          backgroundColor: theme.primary,
        }}
      />
    </View>
  );
}
