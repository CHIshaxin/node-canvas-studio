import React from 'react';
import type { CanvasNode } from '../types/canvas';

interface OverviewNodeProps {
  node: CanvasNode;
  selected: boolean;
  onDrag: (id: string, event: React.PointerEvent) => void;
  onFocus: (id: string) => void;
}

// A distant card is too small to use its editor, ports or video controls.
export const OverviewNode = React.memo(function OverviewNode({
  node, selected, onDrag, onFocus,
}: OverviewNodeProps) {
  const preview = node.data.imageUrl || node.data.videoPosterUrl;
  return (
    <div
      data-node-id={node.id}
      data-overview={node.type}
      data-selected={selected}
      aria-label={node.title}
      style={{ left: node.x, top: node.y, width: node.width, height: node.height }}
      onPointerDown={event => {
        if (event.button !== 0) return;
        event.stopPropagation();
        onDrag(node.id, event);
      }}
      onDoubleClick={event => {
        event.stopPropagation();
        onFocus(node.id);
      }}
    >
      {preview ? <img draggable={false} alt="" src={preview} loading="lazy" /> : node.title}
    </div>
  );
});
