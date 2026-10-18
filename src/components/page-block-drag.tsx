import type { ReactNode } from 'react';
import { View } from 'react-native';
export type PageBlockDragProps = {
  id: string;
  index: number;
  disabled?: boolean;
  onMove: (id: string, index: number) => void;
  children: ReactNode;
};
/** Native uses the same visible move controls; pointer dragging is web-only. */
export function PageBlockDrag({ children }: PageBlockDragProps) {
  return <View>{children}</View>;
}
