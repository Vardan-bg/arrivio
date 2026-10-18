import { useRef } from 'react';
import { useTheme } from '@/hooks/use-theme';
import type { OperationsRangeHandleProps } from './operations-range-handle';

/** DOM pointer capture keeps dragging reliable outside the handle and touchAction
 * prevents browser scrolling. Native uses PanResponder behind the same interface. */
export function OperationsRangeHandle(props: OperationsRangeHandleProps) {
  const theme = useTheme(),
    origin = useRef<number | null>(null);
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={props.label}
      aria-valuemin={props.minimum}
      aria-valuemax={props.maximum}
      aria-valuenow={props.value}
      aria-valuetext={props.text}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.focus();
        origin.current = e.clientX;
        e.currentTarget.setPointerCapture(e.pointerId);
        props.onStart();
      }}
      onPointerMove={(e) => {
        if (origin.current !== null) {
          e.stopPropagation();
          props.onDrag(e.clientX - origin.current);
        }
      }}
      onPointerUp={(e) => {
        if (origin.current === null) return;
        e.stopPropagation();
        props.onDrag(e.clientX - origin.current);
        origin.current = null;
        props.onEnd();
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          e.currentTarget.releasePointerCapture(e.pointerId);
      }}
      onPointerCancel={() => {
        origin.current = null;
        props.onCancel();
      }}
      onLostPointerCapture={() => {
        if (origin.current !== null) {
          origin.current = null;
          props.onCancel();
        }
      }}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        const amount = e.shiftKey ? 10 : 1;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          props.onStep(-amount);
        }
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          props.onStep(amount);
        }
      }}
      style={{
        boxSizing: 'border-box',
        width: 44,
        minHeight: 44,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        touchAction: 'none',
        cursor: 'ew-resize',
        userSelect: 'none',
      }}
    >
      <span
        aria-hidden
        data-testid="operations-range-handle-chrome"
        style={{
          boxSizing: 'border-box',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: 32,
          width: 24,
          border: `2px solid ${theme.timelineCursor}`,
          borderRadius: 7,
          background: 'transparent',
        }}
      >
        <span
          style={{
            height: 16,
            width: 4,
            borderLeft: `1px solid ${theme.timelineCursor}`,
            borderRight: `1px solid ${theme.timelineCursor}`,
          }}
        />
      </span>
    </div>
  );
}
