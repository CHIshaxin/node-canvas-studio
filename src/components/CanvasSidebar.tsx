import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { PanelLeft, PanelLeftClose, Pencil, Plus, Trash2 } from 'lucide-react';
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
      setEditingId(null);
      setConfirmDeleteId(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (editingId) {
        e.stopPropagation();
        setEditingId(null);
        return;
      }
      if (confirmDeleteId) {
        e.stopPropagation();
        setConfirmDeleteId(null);
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, editingId, confirmDeleteId, onClose]);

  const startRename = (canvas: CanvasWorkspaceMeta) => {
    skipBlurCommitRef.current = false;
    setConfirmDeleteId(null);
    setEditingId(canvas.id);
    setDraftTitle(canvas.isCustomTitle ? canvas.title : '');
  };

  const commitRename = (canvasId: string) => {
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false;
      return;
    }
    onRenameCanvas(canvasId, draftTitle.trim());
    setEditingId(null);
  };

  const handleConfirmDelete = (canvasId: string) => {
    setConfirmDeleteId(null);
    if (editingId === canvasId) setEditingId(null);
    onDeleteCanvas(canvasId);
  };

  return (
    <div
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed top-4 left-4 z-40 select-none"
    >
      <AnimatePresence initial={false} mode="wait">
        {!isOpen ? (
          <motion.button
            key="sidebar-toggle-collapsed"
            type="button"
            aria-label="展开画布边栏"
            data-tooltip="展开画布边栏"
            data-tooltip-side="right"
            onClick={onToggleOpen}
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.92 }}
            transition={{ duration: prefersReducedMotion ? 0.08 : 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="w-10 h-10 rounded-[12px] obsidian-chrome flex items-center justify-center text-zinc-300 hover:text-white transition-[color,background-color,border-color] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5E8BFF]"
          >
            <PanelLeft className="w-[18px] h-[18px] stroke-[1.75]" />
          </motion.button>
        ) : (
          <motion.aside
            key="sidebar-panel-expanded"
            aria-label="多画布列表"
            initial={
              prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: -12, scale: 0.97 }
            }
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={
              prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: -10, scale: 0.97 }
            }
            transition={{ duration: prefersReducedMotion ? 0.08 : 0.2, ease: [0.22, 1, 0.36, 1] }}
            style={{ transformOrigin: 'top left' }}
            className="w-[280px] max-h-[calc(100vh-32px)] rounded-[14px] obsidian-chrome flex flex-col overflow-hidden text-zinc-100"
          >
            {/* Header with strong title hierarchy and collapse button */}
            <div className="flex items-center justify-between px-4 pt-4 pb-3">
              <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-zinc-50 leading-none">
                画布
              </h2>
              <button
                type="button"
                aria-label="收起画布边栏"
                data-tooltip="收起画布边栏"
                data-tooltip-side="bottom"
                onClick={onClose}
                className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[#9E9EA9] hover:text-zinc-100 hover:bg-white/[0.07] transition-[color,background-color] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5E8BFF]"
              >
                <PanelLeftClose className="w-4 h-4 stroke-[1.75]" />
              </button>
            </div>

            {/* Single clear primary action */}
            <div className="px-3.5 pb-3.5 border-b border-white/[0.08]">
              <button
                type="button"
                onClick={onCreateCanvas}
                className="w-full h-9 rounded-[9px] bg-[#5E8BFF] hover:bg-[#7098FF] active:bg-[#527DF0] text-[14px] font-medium text-white flex items-center justify-center gap-1.5 transition-[background-color,transform] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/60"
              >
                <Plus className="w-4 h-4 stroke-[2.2]" />
                <span>新建画布</span>
              </button>
            </div>

            {/* Scrollable flat canvas rows separated by spacing and subtle tint */}
            <div
              data-wheel-scroll="true"
              className="flex-1 overflow-y-auto px-2 py-2.5 space-y-1"
            >
              {canvases.map((canvas) => {
                const isActive = canvas.id === activeCanvasId;
                const isEditing = editingId === canvas.id;
                const isConfirmingDelete = confirmDeleteId === canvas.id;

                return (
                  <div
                    key={canvas.id}
                    className={`group/canvas relative flex items-center gap-2 rounded-[10px] px-2.5 py-2 transition-[background-color,color] duration-150 ${
                      isActive
                        ? 'bg-white/[0.085] text-zinc-50'
                        : 'text-zinc-300 hover:bg-white/[0.045] hover:text-zinc-100'
                    }`}
                  >
                    {/* Minimal active vertical indicator */}
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-2 bottom-2 w-[2.5px] rounded-full bg-zinc-100"
                      />
                    )}

                    {isEditing ? (
                      <input
                        ref={inputRef}
                        type="text"
                        value={draftTitle}
                        placeholder={canvas.isCustomTitle ? DEFAULT_CANVAS_TITLE : canvas.title}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        onBlur={() => commitRename(canvas.id)}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            onRenameCanvas(canvas.id, draftTitle.trim());
                            skipBlurCommitRef.current = true;
                            setEditingId(null);
                          } else if (e.key === 'Escape') {
                            skipBlurCommitRef.current = true;
                            setEditingId(null);
                          }
                        }}
                        className="flex-1 min-w-0 h-8 px-2 rounded-[7px] bg-black/50 border border-white/[0.18] text-[14px] text-zinc-100 placeholder:text-[#9E9EA9] outline-none focus:border-[#5E8BFF]"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (!isActive) {
                            onSelectCanvas(canvas.id);
                          }
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          startRename(canvas);
                        }}
                        className="flex-1 min-w-0 text-left cursor-pointer pl-1 py-0.5 focus-visible:outline-none"
                      >
                        <div className="text-[14px] font-medium leading-[1.4] truncate">
                          {canvas.title}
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
                          确认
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
