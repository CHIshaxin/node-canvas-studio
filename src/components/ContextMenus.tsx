import React, { useRef } from 'react';
import { motion } from 'motion/react';
import {
  AlignLeft,
  Frame,
  Image as ImageIcon,
  StickyNote,
  Upload,
  Video as VideoIcon,
} from 'lucide-react';
import { canNodesConnect } from '../data/presets';
import { ContextMenuState, NodeType } from '../types/canvas';

interface ContextMenusProps {
  menu: ContextMenuState;
  sourceNodeType?: NodeType;
  targetNodeType?: NodeType;
  viewportSize: { width: number; height: number };
  onClose: () => void;
  onCreateNode: (
    type: NodeType,
    worldX: number,
    worldY: number,
    connectFromId?: string,
    connectToId?: string
  ) => void;
  onUploadAssetAt: (file: File, worldX: number, worldY: number) => void;
  onUploadReferences?: (
    targetNodeId: string,
    files: FileList,
    anchor?: { x: number; y: number }
  ) => void;
}

export const ContextMenus: React.FC<ContextMenusProps> = ({
  menu,
  sourceNodeType,
  targetNodeType,
  viewportSize,
  onClose,
  onCreateNode,
  onUploadAssetAt,
  onUploadReferences,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const panel = useRef<HTMLDivElement>(null);
  const [height, setHeight] = React.useState(0);

  React.useLayoutEffect(() => {
    if (!panel.current) return;
    setHeight(panel.current.offsetHeight);
    panel.current.focus({ preventScroll: true });
  }, [menu, viewportSize.height]);

  const navigate = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const items = Array.from(event.currentTarget.querySelectorAll('button:not(:disabled)')) as HTMLButtonElement[];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const shortcut = items.find(item => item.querySelector('kbd')?.textContent === event.key.toUpperCase());
    event.stopPropagation();
    if (shortcut) shortcut.click();
    else if (event.key === 'Escape') onClose();
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const next = event.key === 'ArrowDown' ? index + 1 : index <= 0 ? items.length - 1 : index - 1;
      items[next % items.length]?.focus();
    } else return;
    event.preventDefault();
  };

  if (!menu) return null;

  const canDragCreateImage = !sourceNodeType || canNodesConnect(sourceNodeType, 'image');
  const canDragInVideo = !targetNodeType || canNodesConnect('video', targetNodeType);
  const isDragIn = menu.kind === 'drag-in';
  const menuWidth = Math.min(252, viewportSize.width - 24);
  const menuHeight = height || 320;
  const left = Math.max(12, Math.min(viewportSize.width - menuWidth - 12, menu.screenX));
  const top = Math.max(12, Math.min(viewportSize.height - menuHeight - 12, menu.screenY));

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      if (menu.kind === 'drag-in' && onUploadReferences) {
        onUploadReferences(
          menu.targetId,
          files,
          menu.placedAtDrop ? { x: menu.worldX, y: menu.worldY } : undefined
        );
      } else {
        onUploadAssetAt(files[0], menu.worldX, menu.worldY);
      }
      onClose();
    }
    e.target.value = '';
  };

  const getUpstreamCoords = (width: number, height: number) => {
    if (menu.kind !== 'drag-in') return { x: menu.worldX, y: menu.worldY };
    return {
      x: menu.placedAtDrop ? menu.worldX - width / 2 : menu.worldX - width,
      y: menu.worldY - height / 2,
    };
  };

  const uploadAccept =
    isDragIn && !canDragInVideo ? 'image/*' : 'image/*,video/*';

  return (
    <motion.div
      ref={panel}
      tabIndex={-1}
      onKeyDown={navigate}
      onDoubleClick={e => e.stopPropagation()}
      data-wheel-scroll="true"
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      initial={{ opacity: 0, scale: 0.96, y: 4 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96, y: 4 }}
      transition={{ duration: 0.17, ease: [0.16, 1, 0.3, 1] }}
      style={{ left, top, width: menuWidth, maxHeight: viewportSize.height - 24, transformOrigin: `${menu.screenX - left}px ${menu.screenY - top}px` }}
      className="studio-menu outline-none overflow-y-auto fixed z-50 rounded-[16px] obsidian-popover p-1.5 text-zinc-100 select-none"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={uploadAccept}
        multiple={isDragIn}
        className="hidden"
        onChange={handleFileChange}
      />

      {menu.kind === 'drag-out' ? (
        <>
          <div className="px-2.5 py-1.5 text-[11px] text-zinc-500 font-medium">引用该节点生成</div>
          <div className="flex flex-col gap-0.5 mt-0.5">
            <button
              type="button"
              onClick={() => {
                onCreateNode('text', menu.worldX, menu.worldY - 140, menu.sourceId);
                onClose();
              }}
              className="w-full flex items-center gap-2.5 p-1.5 rounded-[9px] hover:bg-white/[0.07] transition-colors cursor-pointer text-left"
            >
              <span className="w-8 h-8 rounded-[7px] bg-white/[0.05] border border-white/[0.08] flex items-center justify-center shrink-0">
                <AlignLeft className="w-3.5 h-3.5 text-zinc-200" />
              </span>
              <div className="min-w-0 pr-1">
                <div className="text-[13px] font-medium text-zinc-100">文本生成</div>
                <div className="text-[11px] text-zinc-500 truncate">脚本、广告词、品牌文案</div>
              </div>
            </button>

            {canDragCreateImage && (
              <button
                type="button"
                onClick={() => {
                  onCreateNode('image', menu.worldX, menu.worldY - 140, menu.sourceId);
                  onClose();
                }}
                className="w-full flex items-center gap-2.5 p-1.5 rounded-[9px] hover:bg-white/[0.07] transition-colors cursor-pointer text-left"
              >
                <span className="w-8 h-8 rounded-[7px] bg-white/[0.05] border border-white/[0.08] flex items-center justify-center shrink-0">
                  <ImageIcon className="w-3.5 h-3.5 text-zinc-200" />
                </span>
                <span className="text-[13px] font-medium text-zinc-100">图片生成</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onCreateNode('video', menu.worldX, menu.worldY - 130, menu.sourceId);
                onClose();
              }}
              className="w-full flex items-center gap-2.5 p-1.5 rounded-[9px] hover:bg-white/[0.07] transition-colors cursor-pointer text-left"
            >
              <span className="w-8 h-8 rounded-[7px] bg-white/[0.05] border border-white/[0.08] flex items-center justify-center shrink-0">
                <VideoIcon className="w-3.5 h-3.5 text-zinc-200" />
              </span>
              <span className="text-[13px] font-medium text-zinc-100">视频生成</span>
            </button>
          </div>
        </>
      ) : menu.kind === 'drag-in' ? (
        <>
          <div className="px-2.5 py-1.5 text-[11px] text-zinc-500 font-medium">添加上游引用</div>
          <div className="flex flex-col gap-0.5 mt-0.5">
            <button
              type="button"
              onClick={() => {
                const pos = getUpstreamCoords(280, 300);
                onCreateNode('text', pos.x, pos.y, undefined, menu.targetId);
                onClose();
              }}
              className="w-full flex items-center gap-2.5 p-1.5 rounded-[9px] hover:bg-white/[0.07] transition-colors cursor-pointer text-left"
            >
              <span className="w-8 h-8 rounded-[7px] bg-white/[0.05] border border-white/[0.08] flex items-center justify-center shrink-0">
                <AlignLeft className="w-3.5 h-3.5 text-zinc-200" />
              </span>
              <div className="min-w-0 pr-1">
                <div className="text-[13px] font-medium text-zinc-100">文本</div>
                <div className="text-[11px] text-zinc-500 truncate">脚本、广告词、品牌文案</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                const pos = getUpstreamCoords(280, 280);
                onCreateNode('image', pos.x, pos.y, undefined, menu.targetId);
                onClose();
              }}
              className="w-full flex items-center gap-2.5 p-1.5 rounded-[9px] hover:bg-white/[0.07] transition-colors cursor-pointer text-left"
            >
              <span className="w-8 h-8 rounded-[7px] bg-white/[0.05] border border-white/[0.08] flex items-center justify-center shrink-0">
                <ImageIcon className="w-3.5 h-3.5 text-zinc-200" />
              </span>
              <span className="text-[13px] font-medium text-zinc-100">图片</span>
            </button>

            {canDragInVideo && (
              <button
                type="button"
                onClick={() => {
                  const pos = getUpstreamCoords(498, 280);
                  onCreateNode('video', pos.x, pos.y, undefined, menu.targetId);
                  onClose();
                }}
                className="w-full flex items-center gap-2.5 p-1.5 rounded-[9px] hover:bg-white/[0.07] transition-colors cursor-pointer text-left"
              >
                <span className="w-8 h-8 rounded-[7px] bg-white/[0.05] border border-white/[0.08] flex items-center justify-center shrink-0">
                  <VideoIcon className="w-3.5 h-3.5 text-zinc-200" />
                </span>
                <span className="text-[13px] font-medium text-zinc-100">视频</span>
              </button>
            )}
          </div>

          <div className="h-px bg-white/[0.07] my-1.5 mx-1.5" />
          <div className="px-2.5 py-1 text-[11px] text-zinc-500 font-medium">本地素材</div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full flex items-center gap-2.5 p-1.5 mt-0.5 rounded-[9px] hover:bg-white/[0.07] transition-colors cursor-pointer text-left"
          >
            <span className="w-8 h-8 rounded-[7px] bg-white/[0.05] border border-white/[0.08] flex items-center justify-center shrink-0">
              <Upload className="w-3.5 h-3.5 text-zinc-200" />
            </span>
            <span className="text-[13px] font-medium text-zinc-100">
              {canDragInVideo ? '上传图片或视频' : '上传图片'}
            </span>
          </button>
        </>
      ) : (
        <>
          <div className="px-2.5 py-1.5 text-[11px] text-zinc-500 font-medium">添加节点</div>
          <div className="flex flex-col gap-0.5 mt-0.5">
            <button
              type="button"
              onClick={() => {
                onCreateNode('image', menu.worldX - 140, menu.worldY - 140);
                onClose();
              }}
              className="w-full flex items-center justify-between gap-2 p-1.5 rounded-[9px] hover:bg-white/[0.07] transition-colors cursor-pointer text-left"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-[7px] bg-white/[0.05] border border-white/[0.08] flex items-center justify-center shrink-0">
                  <ImageIcon className="w-3.5 h-3.5 text-zinc-200" />
                </span>
                <span className="text-[13px] font-medium text-zinc-100">图片</span>
              </div>
              <kbd className="obsidian-kbd mr-1">I</kbd>
            </button>

            <button
              type="button"
              onClick={() => {
                onCreateNode('video', menu.worldX - 230, menu.worldY - 130);
                onClose();
              }}
              className="w-full flex items-center justify-between gap-2 p-1.5 rounded-[9px] hover:bg-white/[0.07] transition-colors cursor-pointer text-left"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-[7px] bg-white/[0.05] border border-white/[0.08] flex items-center justify-center shrink-0">
                  <VideoIcon className="w-3.5 h-3.5 text-zinc-200" />
                </span>
                <span className="text-[13px] font-medium text-zinc-100">视频</span>
              </div>
              <kbd className="obsidian-kbd mr-1">M</kbd>
            </button>

            <button
              type="button"
              onClick={() => {
                onCreateNode('text', menu.worldX - 130, menu.worldY - 140);
                onClose();
              }}
              className="w-full flex items-center justify-between gap-2 p-1.5 rounded-[9px] hover:bg-white/[0.07] transition-colors cursor-pointer text-left"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-[7px] bg-white/[0.05] border border-white/[0.08] flex items-center justify-center shrink-0">
                  <AlignLeft className="w-3.5 h-3.5 text-zinc-200" />
                </span>
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-zinc-100">文本</div>
                  <div className="text-[11px] text-zinc-500 truncate">脚本、广告词、文案</div>
                </div>
              </div>
              <kbd className="obsidian-kbd mr-1">T</kbd>
            </button>

            <button
              type="button"
              onClick={() => {
                onCreateNode('annotation', menu.worldX - 120, menu.worldY - 90);
                onClose();
              }}
              className="w-full flex items-center justify-between gap-2 p-1.5 rounded-[9px] hover:bg-white/[0.07] transition-colors cursor-pointer text-left"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-[7px] bg-amber-400/12 border border-amber-400/30 flex items-center justify-center shrink-0">
                  <StickyNote className="w-3.5 h-3.5 text-amber-300" />
                </span>
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-zinc-100">注释</div>
                  <div className="text-[11px] text-zinc-500 truncate">高对比便签直写</div>
                </div>
              </div>
              <kbd className="obsidian-kbd mr-1">N</kbd>
            </button>

            <button
              type="button"
              onClick={() => {
                onCreateNode('container', menu.worldX - 240, menu.worldY - 180);
                onClose();
              }}
              className="w-full flex items-center justify-between gap-2 p-1.5 rounded-[9px] hover:bg-white/[0.07] transition-colors cursor-pointer text-left"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-[7px] bg-[#5E8BFF]/12 border border-[#5E8BFF]/30 flex items-center justify-center shrink-0">
                  <Frame className="w-3.5 h-3.5 text-[#84A8FF]" />
                </span>
                <span className="text-[13px] font-medium text-zinc-100">分组容器</span>
              </div>
              <kbd className="obsidian-kbd mr-1">F</kbd>
            </button>
          </div>

          <div className="h-px bg-white/[0.07] my-1.5 mx-1.5" />
          <div className="px-2.5 py-1 text-[11px] text-zinc-500 font-medium">添加资源</div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full flex items-center gap-2.5 p-1.5 mt-0.5 rounded-[9px] hover:bg-white/[0.07] transition-colors cursor-pointer text-left"
          >
            <span className="w-8 h-8 rounded-[7px] bg-white/[0.05] border border-white/[0.08] flex items-center justify-center shrink-0">
              <Upload className="w-3.5 h-3.5 text-zinc-200" />
            </span>
            <span className="text-[13px] font-medium text-zinc-100">上传图片或视频</span>
          </button>
        </>
      )}
    </motion.div>
  );
};
