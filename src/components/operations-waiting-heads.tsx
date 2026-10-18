import { useState } from 'react';
import { View } from 'react-native';
import { OperationsPetHead } from './operations-pet';
import { ThemedText } from './themed-text';

/** 18px faces, 2px gaps; reserve 10px for a leading + when not all faces fit. */
export function waitingHeadLayout(count: number, width: number) {
  if (count === 0) return { visible: 0, overflow: false };
  // Unmeasured (width 0) shows nothing rather than a lone "+": the first
  // onLayout paints the real fit one frame later.
  if (width <= 0) return { visible: 0, overflow: false };
  if (count * 20 - 2 <= width) return { visible: count, overflow: false };
  return { visible: Math.max(0, Math.min(count, Math.floor((width - 10) / 20))), overflow: true };
}

export function OperationsWaitingHeads({
  count,
  assignmentId,
}: {
  count: number;
  assignmentId: string;
}) {
  const [width, setWidth] = useState(0);
  const { visible, overflow } = waitingHeadLayout(count, width);
  return (
    <View
      aria-hidden={true}
      testID={`operations-waiting-heads-${assignmentId}`}
      pointerEvents="none"
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{
        flex: 1,
        minWidth: 12,
        height: 18,
        flexDirection: 'row',
        gap: 2,
        alignItems: 'center',
        justifyContent: 'flex-end',
        overflow: 'hidden',
      }}
    >
      {overflow && (
        <ThemedText
          testID="operations-waiting-heads-more"
          style={{ width: 10, fontSize: 12, textAlign: 'center' }}
        >
          +
        </ThemedText>
      )}
      {Array.from({ length: visible }, (_, i) => (
        <OperationsPetHead key={i} />
      ))}
    </View>
  );
}
