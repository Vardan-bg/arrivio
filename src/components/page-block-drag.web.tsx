import { useState } from 'react';
import type { PageBlockDragProps, PageRowDropProps } from './page-block-drag';

const mime = 'application/x-attndio-page-block';

export function PageBlockDrag({
  id,
  disabled,
  weight = 1,
  compact,
  accent,
  dragging,
  onDraggingChange,
  onMove,
  children,
}: PageBlockDragProps) {
  const [edge, setEdge] = useState<'before' | 'after' | null>(null);
  return (
    <div
      data-testid={`drag-block-${id}`}
      data-drop-edge={dragging && edge ? edge : undefined}
      onDragStart={(event) => {
        event.dataTransfer.setData(mime, id);
        event.dataTransfer.effectAllowed = 'move';
        onDraggingChange(id);
      }}
      onDragEnd={() => {
        setEdge(null);
        onDraggingChange(null);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setEdge(null);
      }}
      onDragOver={(event) => {
        if (!disabled && dragging !== id && event.dataTransfer.types.includes(mime)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          const bounds = event.currentTarget.getBoundingClientRect();
          setEdge(event.clientX < bounds.left + bounds.width / 2 ? 'before' : 'after');
        }
      }}
      onDrop={(event) => {
        const from = event.dataTransfer.getData(mime);
        if (!disabled && from && from !== id) {
          event.preventDefault();
          const bounds = event.currentTarget.getBoundingClientRect();
          onMove(from, event.clientX < bounds.left + bounds.width / 2 ? 'before' : 'after');
        }
        setEdge(null);
        onDraggingChange(null);
      }}
      style={{
        flexGrow: weight,
        flexBasis: compact ? 44 : 86,
        minWidth: compact ? 44 : 86,
        position: 'relative',
        cursor: disabled ? 'default' : dragging === id ? 'grabbing' : 'grab',
        opacity: dragging === id ? 0.45 : 1,
      }}
    >
      {children}
      {/* A dedicated handle avoids the native button/responder swallowing drag start. */}
      <div
        data-testid={`drag-handle-${id}`}
        draggable={!disabled}
        aria-hidden
        style={{
          position: 'absolute',
          top: 3,
          right: 2,
          width: 24,
          height: 26,
          cursor: disabled ? 'default' : 'grab',
        }}
      />
      {dragging && edge && (
        <div
          aria-hidden
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            width: 4,
            borderRadius: 4,
            background: accent,
            pointerEvents: 'none',
            ...(edge === 'before' ? { left: -5 } : { right: -5 }),
          }}
        />
      )}
    </div>
  );
}

export function PageRowDrop({ id, disabled, active, accent, onMove, children }: PageRowDropProps) {
  const [hover, setHover] = useState(false);
  return (
    <div
      data-testid={id}
      onDragOver={(event) => {
        if (!disabled && event.dataTransfer.types.includes(mime)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          setHover(true);
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHover(false);
      }}
      onDrop={(event) => {
        const from = event.dataTransfer.getData(mime);
        if (!disabled && from) {
          event.preventDefault();
          onMove(from);
        }
        setHover(false);
      }}
      style={{
        borderRadius: 6,
        outline: active && hover ? `2px solid ${accent}` : undefined,
      }}
    >
      {children}
    </div>
  );
}
