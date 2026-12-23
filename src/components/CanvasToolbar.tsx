import React, { useRef } from 'react';
import {
  Download,
  Hand,
  Keyboard,
  Magnet,
  Map as MapIcon,
  Maximize,
  MousePointer2,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  CanvasNode,
  CanvasTag,
  TagColorId,
  TagFilterMode,
  ViewportState,
} from '../types/canvas';
import { TagFilterPopover } from './TagFilterPopover';
import { ZoomSlider } from './ZoomSlider';

export type CanvasToolMode = 'select' | 'pan';

interface CanvasToolbarProps {
  viewport: ViewportState;
  nodes: CanvasNode[];
  snapToGrid: boolean;
  toolMode: CanvasToolMode;
  isSpacePressed: boolean;
  showMiniMap: boolean;
  tagCatalog: CanvasTag[];
  activeTagFilters: string[];
  tagFilterMode: TagFilterMode;
  selectedNodeCount: number;
  onToggleSnapToGrid: () => void;
  onToggleMiniMap: () => void;
  onZoomStep: (targetK: number) => void;
  onFitView: () => void;
  onExportJson: () => void;
  onImportJson: (jsonText: string) => void;
  onResetCanvas: () => void;
  onToggleTagFilter: (tagName: string) => void;
  onClearTagFilters: () => void;
  onChangeTagFilterMode: (mode: TagFilterMode) => void;
  onCreateTag: (name: string, color: TagColorId, applyToSelected: boolean) => void;
  onUpdateTagColor: (tagName: string, color: TagColorId) => void;
  onDeleteTag: (tagName: string) => void;
  onAssignTagToSelected: (tagName: string) => void;
  onChangeToolMode: (mode: CanvasToolMode) => void;
  onOpenShortcuts: () => void;
}

export const CanvasToolbar: React.FC<CanvasToolbarProps> = ({
  viewport,
  nodes,
  snapToGrid,
  toolMode,
  isSpacePressed,
  showMiniMap,
  tagCatalog,
  activeTagFilters,
  tagFilterMode,
  selectedNodeCount,
  onToggleSnapToGrid,
  onToggleMiniMap,
  onZoomStep,
  onFitView,
  onExportJson,
  onImportJson,
  onResetCanvas,
  onToggleTagFilter,
  onClearTagFilters,
  onChangeTagFilterMode,
  onCreateTag,
  onUpdateTagColor,
  onDeleteTag,
  onAssignTagToSelected,
  onChangeToolMode,
  onOpenShortcuts,
}) => {
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const prefersReducedMotion = useReducedMotion();
  const effectiveMode: CanvasToolMode = isSpacePressed ? 'pan' : toolMode;
  const activeModeLabel = effectiveMode === 'select' ? '选择与框选' : '抓手平移';

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportJson(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <>
      {/* Top-Right Workspace Persistence & Tag Controls */}
      <div
        data-no-drag="true"
        onPointerDown={(e) => e.stopPropagation()}
        className="fixed top-4 right-4 z-30 h-10 flex items-center gap-0.5 p-1 rounded-[12px] obsidian-chrome select-none"
      >
        <TagFilterPopover
          nodes={nodes}
          tagCatalog={tagCatalog}
          activeTagFilters={activeTagFilters}
          tagFilterMode={tagFilterMode}
          selectedNodeCount={selectedNodeCount}
          onToggleTagFilter={onToggleTagFilter}
          onClearTagFilters={onClearTagFilters}
          onChangeFilterMode={onChangeTagFilterMode}
          onCreateTag={onCreateTag}
          onUpdateTagColor={onUpdateTagColor}
          onDeleteTag={onDeleteTag}
          onAssignTagToSelected={onAssignTagToSelected}
        />
        <span className="w-px h-4 bg-white/[0.08] mx-1" aria-hidden="true" />
        <input
          ref={importInputRef}
          type="file"
          accept="application/json"
          className="hidden"
          onChange={handleImportFile}
        />
        <button
          type="button"
          data-tooltip="导出画布 JSON"
          data-tooltip-side="bottom"
          onClick={onExportJson}
          className="h-8 flex items-center gap-1.5 px-2.5 rounded-[8px] hover:bg-white/[0.07] text-[13px] font-medium text-zinc-200 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 text-zinc-400" />
          <span>导出</span>
        </button>
        <button
          type="button"
          data-tooltip="导入画布 JSON"
          data-tooltip-side="bottom"
          onClick={() => importInputRef.current?.click()}
          className="h-8 flex items-center gap-1.5 px-2.5 rounded-[8px] hover:bg-white/[0.07] text-[13px] font-medium text-zinc-200 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Upload className="w-3.5 h-3.5 text-zinc-400" />
          <span>导入</span>
        </button>
        <span className="w-px h-4 bg-white/[0.08] mx-1" aria-hidden="true" />
        <button
          type="button"
          data-tooltip="清空画布"
          data-tooltip-side="bottom"
          onClick={onResetCanvas}
          className="h-8 flex items-center gap-1.5 px-2.5 rounded-[8px] hover:bg-white/[0.07] text-[13px] font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>重置</span>
        </button>
      </div>

      {/* Bottom-Right Precision Viewport & History Dock */}
      <div
        data-no-drag="true"
        onPointerDown={(e) => e.stopPropagation()}
        className="fixed bottom-4 right-4 z-30 h-10 flex items-center gap-0.5 p-1 rounded-[12px] obsidian-chrome select-none"
      >
        <button
          type="button"
          aria-label={activeModeLabel}
          data-tooltip={activeModeLabel}
          data-tooltip-side="top"
          onClick={() => onChangeToolMode(toolMode === 'select' ? 'pan' : 'select')}
          className="relative w-8 h-8 rounded-[8px] flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07] border border-transparent transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5E8BFF]"
        >
          <span className="relative w-4 h-4 flex items-center justify-center">
            <AnimatePresence initial={false} mode="wait">
              <motion.span
                key={effectiveMode}
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.78 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.78 }}
                transition={{ duration: prefersReducedMotion ? 0.08 : 0.14, ease: [0.16, 1, 0.3, 1] }}
                className="flex items-center justify-center"
              >
                {effectiveMode === 'select' ? (
                  <MousePointer2 className="w-3.5 h-3.5 stroke-[1.8]" />
                ) : (
                  <Hand className="w-3.5 h-3.5 stroke-[1.8]" />
                )}
              </motion.span>
            </AnimatePresence>
          </span>
        </button>

        <span className="w-px h-4 bg-white/[0.08] mx-1" aria-hidden="true" />

        <ZoomSlider value={viewport.k} onChange={onZoomStep} />

        <span className="w-px h-4 bg-white/[0.08] mx-1" aria-hidden="true" />

        <button
          type="button"
          data-tooltip={snapToGrid ? '网格吸附：已开启' : '网格吸附：已关闭'}
          data-tooltip-side="top"
          aria-label={snapToGrid ? '关闭网格吸附' : '开启网格吸附'}
          aria-pressed={snapToGrid}
          onClick={onToggleSnapToGrid}
          className={`w-8 h-8 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer border border-transparent hover:bg-white/[0.07] ${
            snapToGrid ? 'text-zinc-100' : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          <Magnet className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          data-tooltip="适应全部节点"
          data-tooltip-side="top"
          aria-label="适应全部节点"
          onClick={onFitView}
          className="w-8 h-8 rounded-[8px] hover:bg-white/[0.07] text-zinc-400 hover:text-zinc-100 flex items-center justify-center transition-colors cursor-pointer"
        >
          <Maximize className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          data-tooltip={showMiniMap ? '隐藏小地图' : '显示小地图'}
          data-tooltip-side="top"
          aria-label={showMiniMap ? '隐藏小地图' : '显示小地图'}
          aria-pressed={showMiniMap}
          onClick={onToggleMiniMap}
          className={`w-8 h-8 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer ${
            showMiniMap
              ? 'bg-white/[0.09] text-zinc-100 border border-white/[0.12]'
              : 'text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-100 border border-transparent'
          }`}
        >
          <MapIcon className="w-3.5 h-3.5" />
        </button>

        <span className="w-px h-4 bg-white/[0.08] mx-1" aria-hidden="true" />

        <button
          type="button"
          aria-label="快捷键速查表"
          data-tooltip="快捷键速查表"
          data-tooltip-side="top"
          onClick={onOpenShortcuts}
          className="w-8 h-8 rounded-[8px] flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07] border border-transparent transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5E8BFF]"
        >
          <Keyboard className="w-3.5 h-3.5 stroke-[1.8]" />
        </button>
      </div>

    </>
  );
};
