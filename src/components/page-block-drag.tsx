import type { ReactNode } from 'react';
import { View } from 'react-native';
export type PageBlockDragProps = {
  id: string;
  disabled?: boolean;
  weight?: number;
  compact?: boolean;
  accent: string;
  dragging: string | null;
  onDraggingChange: (id: string | null) => void;
  onMove: (id: string, edge: 'before' | 'after') => void;
  children: ReactNode;
};
export type PageRowDropProps = {
  id: string;
  disabled?: boolean;
  active: boolean;
  accent: string;
  onMove: (id: string) => void;
  children: ReactNode;
};
/** Native uses the same visible move controls; pointer dragging is web-only. */
export function PageBlockDrag({ children, weight = 1, compact }: PageBlockDragProps) {
  return (
    <View style={{ flexGrow: weight, flexBasis: compact ? 44 : 86, minWidth: compact ? 44 : 86 }}>
      {children}
    </View>
  );
}
export function PageRowDrop({ children }: PageRowDropProps) {
  return <View>{children}</View>;
}
