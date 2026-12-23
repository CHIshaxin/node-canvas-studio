import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { usePanelDismiss } from '../hooks/usePanelDismiss';
import { Layers, ChevronDown, Search, Pencil, Plus, Trash2, Check, SquareDashed } from 'lucide-react';
import { CanvasWorkspaceMeta, DEFAULT_CANVAS_TITLE } from '../utils/canvasRegistry';

interface CanvasSidebarProps {
  isOpen: boolean;
  canvases: CanvasWorkspaceMeta[];
  activeCanvasId: string;
  onToggleOpen: () => void;
  onClose: () => void;
  onCreateCanvas: () => void;
  onSelectCanvas: (canvasId: string) => void;
  onRenameCanvas: (canvasId: string, nextTitle: string) => void;
  onDeleteCanvas: (canvasId: string) => void;
}

export const CanvasSidebar: React.FC<CanvasSidebarProps> = ({
  isOpen,
  canvases,
  activeCanvasId,
  onToggleOpen,
  onClose,
  onCreateCanvas,
  onSelectCanvas,
  onRenameCanvas,
  onDeleteCanvas,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const skipBlurCommitRef = useRef(false);

  useEffect(() => {
    if (editingId && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingId]);

  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      setEditingId(null);
      setConfirmDeleteId(null);
    }
  }, [isOpen]);

  const { root, trigger } = usePanelDismiss(isOpen, onClose, () => {
    if (editingId) {
      skipBlurCommitRef.current = true;
      setEditingId(null);
    } else if (confirmDeleteId) {
      setConfirmDeleteId(null);
    } else {
      onClose();
    }
  });
  const filtered = canvases.filter(canvas => canvas.title.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    if (isOpen && !query) root.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, query, root]);

  const startRename = (canvas: CanvasWorkspaceMeta) => {
    skipBlurCommitRef.current = false;
    setConfirmDeleteId(null);
    setEditingId(canvas.id);
    setDraftTitle(canvas.title);
  };

  const commitRename = (canvasId: string) => {
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false;
      return;
    }
    if (draftTitle.trim() !== canvases.find(canvas => canvas.id === canvasId)?.title) {
      onRenameCanvas(canvasId, draftTitle.trim());
    }
    setEditingId(null);
  };

  const handleConfirmDelete = (canvasId: string) => {
    setConfirmDeleteId(null);
    if (editingId === canvasId) setEditingId(null);
    onDeleteCanvas(canvasId);
    setQuery('');
  };

  return (
    <div
      ref={root}
      onKeyDown={event => {
        if (isOpen) event.stopPropagation();
      }}
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      className="canvas-switcher fixed top-4 left-4 z-[45] select-none"
    >
      <button ref={trigger} aria-expanded={isOpen} aria-controls="canvas-list"
        aria-label={isOpen ? '收起画布边栏' : '展开画布边栏'} onClick={onToggleOpen}
        className="canvas-trigger h-[42px] px-3 gap-2.5 obsidian-chrome rounded-[14px] flex items-center cursor-pointer">
        <Layers size={18} className="text-[#91b4ff]" />
        <span className="truncate max-w-[min(42vw,260px)] text-[13px] font-medium">
          {canvases.find(canvas => canvas.id === activeCanvasId)?.title || DEFAULT_CANVAS_TITLE}
        </span>
        <ChevronDown size={14} className="text-zinc-400" />
      </button>
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.aside id="canvas-list" aria-label="多画布列表"
            initial={prefersReducedMotion ? false : { opacity: 0, y: -5, scale: .98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4, scale: .98 }}
            transition={{ duration: .16, ease: [.2, .75, .25, 1] }}
            className="absolute top-full left-0 mt-2 w-[min(310px,calc(100vw-32px))] max-h-[calc(100dvh-84px)] rounded-2xl obsidian-popover flex flex-col overflow-hidden origin-top-left">
            <div className="flex items-center justify-between px-4 py-3">
              <h2 className="text-sm font-medium">我的画布 <span className="ml-1 text-xs text-zinc-500 tabular-nums">{canvases.length}</span></h2>
              <button onClick={onCreateCanvas} className="flex h-8 px-2 items-center gap-1 text-xs rounded-lg text-blue-200 bg-blue-400/10 hover:bg-blue-400/20 cursor-pointer">
                <Plus size={15} />新建画布
              </button>
            </div>
            {(canvases.length > 5 || query) && (
              <label className="mx-3 mb-2 px-2.5 flex items-center gap-2 bg-black/25 border border-white/10 rounded-lg focus-within:border-blue-400/60">
                <Search size={14} className="text-zinc-400" />
                <input value={query} onChange={e => setQuery(e.target.value)}
                  aria-label="搜索画布" placeholder="搜索画布" className="h-8 w-full text-[13px] outline-none" />
              </label>
            )}
            <div data-wheel-scroll="true" className="overflow-y-auto overscroll-contain px-2 pb-2 space-y-1">
              {!filtered.length && <p className="py-6 text-center text-sm text-zinc-400">未找到匹配的画布</p>}
              {filtered.map((canvas) => {
                const isActive = canvas.id === activeCanvasId;
                const isEditing = editingId === canvas.id;
                const isConfirmingDelete = confirmDeleteId === canvas.id;

                return (
                  <div
                    key={canvas.id}
                    className={`group/canvas relative flex items-center gap-2 rounded-[10px] px-2.5 py-2 transition-[background-color,color] duration-150 ${
                      isActive
                        ? 'bg-[#628fff]/12 text-zinc-50'
                        : 'text-zinc-300 hover:bg-white/[0.045] hover:text-zinc-100'
                    }`}
                  >
                    {isActive ? <Check size={16} className="shrink-0 text-blue-300" /> :
                      <SquareDashed size={15} className="shrink-0 text-zinc-500" />}
                    {isEditing ? (
                      <input
                        aria-label="画布名称"
                        ref={inputRef}
                        type="text"
                        value={draftTitle}
                        placeholder={canvas.isCustomTitle ? DEFAULT_CANVAS_TITLE : canvas.title}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        onBlur={() => commitRename(canvas.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            commitRename(canvas.id);
                          }
                        }}
                        className="flex-1 min-w-0 h-8 px-2 rounded-[7px] bg-black/50 border border-white/[0.18] text-[14px] text-zinc-100 placeholder:text-[#9E9EA9] outline-none focus:border-[#5E8BFF]"
                      />
                    ) : (
                      <button
                        type="button"
                        aria-current={isActive ? 'page' : undefined}
                        aria-label={canvas.title}
                        onClick={() => onSelectCanvas(canvas.id)}
                        className="flex-1 min-w-0 text-left cursor-pointer rounded-md py-0.5"
                      >
                        <div className="text-[13px] font-medium leading-[1.4] truncate">
                          {canvas.title}
                        </div>
                        <div className="text-[11px] mt-1 text-zinc-400 tabular-nums">
                          {canvas.nodeCount ? `${canvas.nodeCount} 个节点 · ${canvas.edgeCount} 条连线` : '空白画布'}
                        </div>
                      </button>
                    )}

                    {!isEditing && isConfirmingDelete && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleConfirmDelete(canvas.id);
                          }}
                          className="h-7 px-2 rounded-[6px] bg-rose-500/18 hover:bg-rose-500/28 text-[13px] font-medium text-rose-300 transition-[background-color,color] duration-150 cursor-pointer whitespace-nowrap"
                        >
                          确认删除
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteId(null);
                          }}
                          className="h-7 px-2 rounded-[6px] hover:bg-white/[0.08] text-[13px] text-[#9E9EA9] hover:text-zinc-100 transition-[background-color,color] duration-150 cursor-pointer whitespace-nowrap"
                        >
                          取消
                        </button>
                      </div>
                    )}

                    {!isEditing && !isConfirmingDelete && (
                      <div
                        className={`flex items-center gap-0.5 shrink-0 transition-opacity duration-150 ${
                          isActive
                            ? 'opacity-100'
                            : 'opacity-0 group-hover/canvas:opacity-100 focus-within:opacity-100'
                        }`}
                      >
                        <button
                          type="button"
                          aria-label={`重命名 ${canvas.title}`}
                          data-tooltip="重命名"
                          data-tooltip-side="top"
                          onClick={(e) => {
                            e.stopPropagation();
                            startRename(canvas);
                          }}
                          className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#9E9EA9] hover:text-zinc-100 hover:bg-white/[0.09] transition-[color,background-color] duration-150 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5 stroke-[1.8]" />
                        </button>
                        <button
                          type="button"
                          aria-label={`删除 ${canvas.title}`}
                          data-tooltip="删除"
                          data-tooltip-side="top"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteId(canvas.id);
                          }}
                          className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#9E9EA9] hover:text-rose-400 hover:bg-rose-500/15 transition-[color,background-color] duration-150 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5 stroke-[1.8]" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </motion.aside>
        )}
      </AnimatePresence>
    </div>
  );
};
