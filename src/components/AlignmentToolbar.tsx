import React from 'react';
import { motion } from 'motion/react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
} from 'lucide-react';
import { NodeAlignment } from '../hooks/useCanvasState';

interface AlignmentToolbarProps {
  disabled?: boolean;
  onAlign: (alignment: NodeAlignment) => void;
}

const HORIZONTAL_ACTIONS: { id: NodeAlignment; label: string; Icon: React.FC<{ className?: string }> }[] = [
  { id: 'left', label: '左对齐', Icon: AlignStartVertical },
  { id: 'center', label: '水平居中', Icon: AlignCenterVertical },
  { id: 'right', label: '右对齐', Icon: AlignEndVertical },
];

const VERTICAL_ACTIONS: { id: NodeAlignment; label: string; Icon: React.FC<{ className?: string }> }[] = [
  { id: 'top', label: '顶对齐', Icon: AlignStartHorizontal },
  { id: 'middle', label: '垂直居中', Icon: AlignCenterHorizontal },
  { id: 'bottom', label: '底对齐', Icon: AlignEndHorizontal },
];

export const AlignmentToolbar: React.FC<AlignmentToolbarProps> = ({ disabled = false, onAlign }) => {
  return (
    <motion.div
      data-no-drag="true"
      initial={{ opacity: 0, y: -6, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.96 }}
      transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
      onPointerDown={(e) => e.stopPropagation()}
      className="selection-alignment fixed top-[64px] left-1/2 -translate-x-1/2 z-30 h-10 flex items-center gap-0.5 p-1 rounded-[12px] obsidian-chrome select-none"
      role="toolbar"
      aria-label="多节点对齐工具栏"
    >
      {HORIZONTAL_ACTIONS.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          disabled={disabled}
          data-tooltip={label}
          data-tooltip-side="bottom"
          aria-label={label}
          onClick={() => onAlign(id)}
          className="w-8 h-8 rounded-[8px] hover:bg-white/[0.08] text-zinc-300 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
        >
          <Icon className="w-3.5 h-3.5" />
        </button>
      ))}

      <span className="w-px h-4 bg-white/[0.08] mx-1" aria-hidden="true" />

      {VERTICAL_ACTIONS.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          disabled={disabled}
          data-tooltip={label}
          data-tooltip-side="bottom"
          aria-label={label}
          onClick={() => onAlign(id)}
          className="w-8 h-8 rounded-[8px] hover:bg-white/[0.08] text-zinc-300 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
        >
          <Icon className="w-3.5 h-3.5" />
        </button>
      ))}
    </motion.div>
  );
};
