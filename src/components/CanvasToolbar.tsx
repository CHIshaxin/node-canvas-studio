import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Focus, Keyboard, Magnet, Map, Maximize, Minus, Plus, SlidersHorizontal } from 'lucide-react';
import { ViewportState } from '../types/canvas';
import { usePanelDismiss } from '../hooks/usePanelDismiss';
import { MAX_ZOOM, MIN_ZOOM } from '../utils/viewport';
import { ZoomSlider } from './ZoomSlider';

export type CanvasToolMode = 'select' | 'pan';

interface CanvasToolbarProps {
  viewport: ViewportState;
  snapToGrid: boolean;
  showMiniMap: boolean;
  hasSelection: boolean;
  onToggleSnapToGrid: () => void;
  onToggleMiniMap: () => void;
  onZoomStep: (targetK: number) => void;
  onFitView: () => void;
  onFitSelection: () => void;
  onOpenShortcuts: () => void;
}

const stops = [MIN_ZOOM, .05, .1, .15, .25, .33, .5, .67, .75, 1, 1.25, 1.5, 2, 2.5, MAX_ZOOM];

export function CanvasToolbar({
  viewport: { k }, snapToGrid, showMiniMap, hasSelection, onToggleSnapToGrid, onToggleMiniMap,
  onZoomStep, onFitView, onFitSelection, onOpenShortcuts,
}: CanvasToolbarProps) {
  const [open, setOpen] = useState(false);
  const { root, trigger } = usePanelDismiss(open, () => setOpen(false));
  const percent = Math.round(k * 100);
  const run = (action: () => void) => {
    setOpen(false);
    action();
  };

  return (
    <div ref={root} data-no-drag="true" data-wheel-scroll="true"
      onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}
      className="view-controls fixed right-4 bottom-4 z-[42] flex items-center p-1 rounded-[14px] obsidian-chrome">
      <button aria-label="缩小" data-tooltip="缩小" disabled={k <= MIN_ZOOM}
        onClick={() => onZoomStep([...stops].reverse().find(z => z < k - .005) ?? MIN_ZOOM)}><Minus /></button>
      <button aria-label="恢复 100% 缩放" data-tooltip="恢复 100% · 1" onClick={() => onZoomStep(1)}
        className="zoom-readout">{percent}%</button>
      <button aria-label="放大" data-tooltip="放大" disabled={k >= MAX_ZOOM}
        onClick={() => onZoomStep(stops.find(z => z > k + .005) ?? MAX_ZOOM)}><Plus /></button>
      <span aria-hidden="true" className="mx-1.5 w-px h-4 bg-white/10" />
      <button aria-label="适应全部节点" data-tooltip="适应全部节点 · 0" onClick={() => run(onFitView)}><Maximize /></button>
      <button ref={trigger} aria-label="视图设置" aria-expanded={open} aria-controls="view-options"
        data-tooltip={open ? undefined : '视图设置'} onClick={() => setOpen(!open)}><SlidersHorizontal /></button>
      <AnimatePresence>
        {open && (
          <motion.div id="view-options" aria-label="视图设置" role="group"
            initial={{ opacity: 0, y: 6, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: .98 }} transition={{ duration: .15 }}
            className="view-options absolute bottom-full right-0 mb-2 w-60 rounded-2xl obsidian-popover p-1.5 origin-bottom-right">
            <div className="flex items-center justify-between px-2.5 pt-2 text-xs text-zinc-400">
              画布缩放 <span className="tabular-nums text-zinc-100">{percent}%</span>
            </div>
            <ZoomSlider value={k} onChange={onZoomStep} />
            <button disabled={!hasSelection} onClick={() => run(onFitSelection)}>
              <Focus />聚焦所选<kbd className="obsidian-kbd ml-auto">2</kbd>
            </button>
            <hr />
            <button role="switch" aria-checked={snapToGrid} onClick={onToggleSnapToGrid}>
              <Magnet />网格吸附<span />
            </button>
            <button role="switch" aria-checked={showMiniMap} onClick={() => run(onToggleMiniMap)}>
              <Map />小地图<span />
            </button>
            <hr />
            <button onClick={() => run(onOpenShortcuts)}>
              <Keyboard />快捷键速查表<kbd className="obsidian-kbd ml-auto">?</kbd>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
