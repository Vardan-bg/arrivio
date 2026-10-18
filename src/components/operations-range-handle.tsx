import { useLayoutEffect, useMemo, useRef } from 'react';
import { PanResponder, View } from 'react-native';
import { useTheme } from '@/hooks/use-theme';

export type OperationsRangeHandleProps = {
  label: string;
  value: number;
  minimum: number;
  maximum: number;
  text: string;
  onStart: () => void;
  onDrag: (dx: number) => void;
  onEnd: () => void;
  onCancel: () => void;
  onStep: (minutes: number) => void;
};
export function OperationsRangeHandle(props: OperationsRangeHandleProps) {
  const theme = useTheme(),
    latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  }, [props]);
  const responder = useMemo(
    () =>
      // PanResponder stores these callbacks; refs are read only on gestures.
      // Match slot-range-picker's stable responder pattern, not a new responder
      // on each drag preview (which would reset native gestureState.dx).
      // eslint-disable-next-line react-hooks/refs
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: () => latest.current.onStart(),
        onPanResponderMove: (_, state) => latest.current.onDrag(state.dx),
        onPanResponderRelease: () => latest.current.onEnd(),
        onPanResponderTerminate: () => latest.current.onCancel(),
        onPanResponderTerminationRequest: () => false,
      }),
    [],
  );
  return (
    <View
      {...responder.panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={props.label}
      accessibilityValue={{
        min: props.minimum,
        max: props.maximum,
        now: props.value,
        text: props.text,
      }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'increment') props.onStep(1);
        if (e.nativeEvent.actionName === 'decrement') props.onStep(-1);
      }}
      style={{
        width: 44,
        minHeight: 44,
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      <View
        testID="operations-range-handle-chrome"
        style={{
          height: 32,
          width: 24,
          justifyContent: 'center',
          alignItems: 'center',
          backgroundColor: 'transparent',
          borderColor: theme.timelineCursor,
          borderWidth: 2,
          borderRadius: 7,
        }}
      >
        <View
          style={{
            height: 16,
            width: 4,
            borderLeftWidth: 1,
            borderRightWidth: 1,
            borderColor: theme.timelineCursor,
          }}
        />
      </View>
    </View>
  );
}
