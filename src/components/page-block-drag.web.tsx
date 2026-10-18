import type { PageBlockDragProps } from './page-block-drag';
const mime = 'application/x-arrivio-page-block';
export function PageBlockDrag({ id, index, disabled, onMove, children }: PageBlockDragProps) {
  return (
    <div
      data-testid={`drag-block-${id}`}
      draggable={!disabled}
      onDragStart={(event) => {
        event.dataTransfer.setData(mime, id);
        event.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={(event) => {
        if (!disabled && event.dataTransfer.types.includes(mime)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
        }
      }}
      onDrop={(event) => {
        const from = event.dataTransfer.getData(mime);
        if (!disabled && from) {
          event.preventDefault();
          onMove(from, index);
        }
      }}
      style={{ minWidth: 0 }}
    >
      {children}
    </div>
  );
}
