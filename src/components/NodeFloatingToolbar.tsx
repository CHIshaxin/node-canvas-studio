import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Download,
  GalleryHorizontalEnd,
  Loader2,
  Maximize2,
  Pause,
  Play,
  SlidersHorizontal,
  Tag,
  Trash2,
  Type,
  Ungroup,
  Upload,
} from 'lucide-react';
import {
  ANNOTATION_COLORS,
  NOTE_COLORS,
  TAG_COLOR_ORDER,
  TAG_COLOR_PALETTE,
  getAnnotationColorPreset,
  getDimensionsForMediaSize,
  getTagColorStyle,
  probeVideoDimensions,
  resolveNodeMediaSource,
} from '../data/presets';
import {
  CanvasNode,
  CanvasTag,
  TagColorId,
  ViewportState,
} from '../types/canvas';
import { saveMediaBlob } from '../utils/mediaStore';

interface NodeFloatingToolbarProps {
  node: CanvasNode;
  viewport: ViewportState;
  tagCatalog: CanvasTag[];
  isVideoPlaying: boolean;
  isVideoDownloading: boolean;
  onToggleVideoPlay: (nodeId: string) => void;
  onDownloadVideo: (nodeId: string) => void;
  onUpdateNode: (
    id: string,
    updater: (node: CanvasNode) => CanvasNode,
    options?: { recordHistory?: boolean; historyLabel?: string }
  ) => void;
  onToggleNodeTag: (nodeId: string, tagName: string, preferredColor?: TagColorId) => void;
  onDeleteNode: (id: string) => void;
  onDuplicateNode: (id: string) => void;
  onToggleCollapse: (id: string) => void;
  onUngroup: (id: string) => void;
  onOpenTextEditor: (id: string) => void;
  onOpenImageEditor: (id: string) => void;
  onExpandImageGroup?: (id: string) => void;
}

export const NodeFloatingToolbar: React.FC<NodeFloatingToolbarProps> = ({
  node,
  viewport,
  tagCatalog,
  isVideoPlaying,
  isVideoDownloading,
  onToggleVideoPlay,
  onDownloadVideo,
  onUpdateNode,
  onToggleNodeTag,
  onDeleteNode,
  onDuplicateNode,
  onToggleCollapse,
  onUngroup,
  onOpenTextEditor,
  onOpenImageEditor,
  onExpandImageGroup,
}) => {
  const [showColorMenu, setShowColorMenu] = useState(false);
  const [showFontMenu, setShowFontMenu] = useState(false);
  const [showTagInput, setShowTagInput] = useState(false);
  const [tagDraft, setTagDraft] = useState('');
  const [tagDraftColor, setTagDraftColor] = useState<TagColorId>('blue');
  const [customHexDraft, setCustomHexDraft] = useState('#FEF08A');

  const rootRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setShowColorMenu(false);
    setShowFontMenu(false);
    setShowTagInput(false);
    setTagDraft('');
  }, [node.id]);

  useEffect(() => {
    if (!showColorMenu && !showFontMenu && !showTagInput) return;
    const handleOutside = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setShowColorMenu(false);
        setShowFontMenu(false);
        setShowTagInput(false);
      }
    };
    window.addEventListener('pointerdown', handleOutside, true);
    return () => window.removeEventListener('pointerdown', handleOutside, true);
  }, [showColorMenu, showFontMenu, showTagInput]);

  const isContainer = node.type === 'container';
  const isAnnotation = node.type === 'annotation';
  const isCollapsedContainer = isContainer && Boolean(node.data.collapsed);
  const hasImage =
    node.type === 'image' && (Boolean(node.data.imageUrl) || Boolean(node.data.imageAssetId));
  const hasVideo =
    node.type === 'video' &&
    (Boolean(node.data.videoUrl) ||
      Boolean(node.data.videoAssetId) ||
      Boolean(node.data.isSimulatedVideo));
  const isUploadedMedia = resolveNodeMediaSource(node) === 'uploaded';
  const nodeTags = node.data.tags ?? [];
  const annotationPreset = isAnnotation ? getAnnotationColorPreset(node.data.noteColor) : null;
  const isCustomAnnotationColor = Boolean(
    isAnnotation &&
      annotationPreset &&
      !ANNOTATION_COLORS.some(
        (c) => c.hex.toLowerCase() === annotationPreset.hex.toLowerCase()
      )
  );
  const annotationFontSize = node.data.annotationFontSize ?? 'md';

  const screenLeft = (node.x + node.width / 2) * viewport.k + viewport.x;
  const headerClearance = isContainer || isAnnotation ? 14 : 28 * viewport.k + 10;
  const screenTop = node.y * viewport.k + viewport.y - headerClearance;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (node.type === 'image' && file.type.startsWith('image/')) {
      saveMediaBlob(file, file.name).then(({ assetId, objectUrl }) => {
        const img = new Image();
        img.onload = () => {
          const dims = getDimensionsForMediaSize(img.naturalWidth, img.naturalHeight);
          onUpdateNode(node.id, (prev) => ({
            ...prev,
            status: 'ready',
            x: Math.round(prev.x + (prev.width - dims.width) / 2),
            y: Math.round(prev.y + (prev.height - dims.height) / 2),
            width: dims.width,
            height: dims.height,
            data: {
              ...prev.data,
              mediaSource: 'uploaded',
              imageUrl: objectUrl,
              imageAssetId: assetId,
              originalImageUrl: undefined,
              originalImageAssetId: undefined,
              originalNaturalWidth: undefined,
              originalNaturalHeight: undefined,
              naturalWidth: img.naturalWidth,
              naturalHeight: img.naturalHeight,
              aspectRatio: dims.aspectRatio,
              imageEdits: { filter: 'none', rotation: 0, flipH: false, flipV: false },
              imageGroup: undefined,
              activeImageIndex: undefined,
              promptText: undefined,
              promptTokens: undefined,
            },
          }));
        };
        img.src = objectUrl;
      });
    } else if (node.type === 'video' && file.type.startsWith('video/')) {
      saveMediaBlob(file, file.name).then(({ assetId, objectUrl }) => {
        probeVideoDimensions(objectUrl).then((meta) => {
          const dims = meta ? getDimensionsForMediaSize(meta.width, meta.height) : null;
          onUpdateNode(node.id, (prev) => ({
            ...prev,
            status: 'ready',
            ...(dims
              ? {
                  x: Math.round(prev.x + (prev.width - dims.width) / 2),
                  y: Math.round(prev.y + (prev.height - dims.height) / 2),
                  width: dims.width,
                  height: dims.height,
                }
              : {}),
            data: {
              ...prev.data,
              mediaSource: 'uploaded',
              videoUrl: objectUrl,
              videoAssetId: assetId,
              isSimulatedVideo: false,
              videoPosterUrl: meta?.posterUrl,
              videoTitle: file.name,
              naturalWidth: meta?.width,
              naturalHeight: meta?.height,
              aspectRatio: dims?.aspectRatio ?? prev.data.aspectRatio,
              videoGroup: undefined,
              activeVideoIndex: undefined,
              promptText: undefined,
              promptTokens: undefined,
            },
          }));
        });
      });
    }
    e.target.value = '';
  };

  const handleDownloadImage = () => {
    if (!node.data.imageUrl) return;
    const a = document.createElement('a');
    a.href = node.data.imageUrl;
    a.download = `${node.title || 'canvas-image'}.jpg`;
    a.click();
  };

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = tagDraft.trim();
    if (!cleaned) return;
    if (!(node.data.tags ?? []).includes(cleaned)) {
      onToggleNodeTag(node.id, cleaned, tagDraftColor);
    }
    setTagDraft('');
    const nextIdx = (TAG_COLOR_ORDER.indexOf(tagDraftColor) + 1) % TAG_COLOR_ORDER.length;
    setTagDraftColor(TAG_COLOR_ORDER[nextIdx]);
  };

  const barClass =
    'relative h-10 flex items-center gap-0.5 p-1 rounded-[12px] obsidian-chrome text-zinc-200';
  const iconBtnClass =
    'w-8 h-8 rounded-[8px] hover:bg-white/[0.08] text-zinc-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer';
  const dangerBtnClass =
    'w-8 h-8 rounded-[8px] hover:bg-rose-500/18 text-zinc-400 hover:text-rose-400 flex items-center justify-center transition-colors cursor-pointer';

  return (
    <div
      ref={rootRef}
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        left: screenLeft,
        top: screenTop,
        transform: 'translate(-50%, -100%)',
      }}
      className="fixed z-40 flex items-center select-none"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={node.type === 'image' ? 'image/*' : node.type === 'video' ? 'video/*' : '*/*'}
        className="hidden"
        onChange={handleFileUpload}
      />

      {/* Empty Image Node */}
      {node.type === 'image' && !hasImage && (
        <div className={barClass}>
          <button
            type="button"
            data-tooltip="上传图片"
            data-tooltip-side="top"
            aria-label="上传图片"
            onClick={() => fileInputRef.current?.click()}
            className={iconBtnClass}
          >
            <Upload className="w-3.5 h-3.5" />
          </button>
          <span className="w-px h-4 bg-white/[0.08] mx-0.5" aria-hidden="true" />
          <button
            type="button"
            data-tooltip="管理标签"
            data-tooltip-side="top"
            aria-label="管理标签"
            onClick={() => setShowTagInput((v) => !v)}
            className={`w-8 h-8 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer ${
              showTagInput ? 'bg-[#5E8BFF]/20 text-[#93B4FF]' : 'text-zinc-300 hover:bg-white/[0.08]'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-tooltip="删除节点"
            data-tooltip-side="top"
            aria-label="删除节点"
            onClick={() => onDeleteNode(node.id)}
            className={dangerBtnClass}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Populated Image Node */}
      {node.type === 'image' && hasImage && (
        <div className={barClass}>
          {(node.data.imageGroup?.length ?? 0) > 1 && onExpandImageGroup && (
            <>
              <button
                type="button"
                data-tooltip="横向展开查看全部图片"
                data-tooltip-side="top"
                onClick={() => {
                  setShowTagInput(false);
                  onExpandImageGroup(node.id);
                }}
                className="h-8 flex items-center gap-1.5 px-2.5 rounded-[8px] hover:bg-[#5E8BFF]/18 text-xs font-medium text-[#9DBBFF] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <GalleryHorizontalEnd className="w-3.5 h-3.5" />
                <span>展开组</span>
              </button>
              <span className="w-px h-4 bg-white/[0.08] mx-0.5" aria-hidden="true" />
            </>
          )}
          <button
            type="button"
            data-tooltip="编辑图片"
            data-tooltip-side="top"
            aria-label="编辑图片"
            onClick={() => {
              setShowTagInput(false);
              onOpenImageEditor(node.id);
            }}
            className={iconBtnClass}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>
          {isUploadedMedia && (
            <button
              type="button"
              data-tooltip="替换图片"
              data-tooltip-side="top"
              aria-label="替换图片"
              onClick={() => fileInputRef.current?.click()}
              className={iconBtnClass}
            >
              <Upload className="w-3.5 h-3.5" />
            </button>
          )}

          <span className="w-px h-4 bg-white/[0.08] mx-0.5" aria-hidden="true" />

          <button
            type="button"
            data-tooltip="管理标签"
            data-tooltip-side="top"
            aria-label="管理标签"
            onClick={() => setShowTagInput((v) => !v)}
            className={`w-8 h-8 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer ${
              showTagInput ? 'bg-[#5E8BFF]/20 text-[#93B4FF]' : 'text-zinc-300 hover:bg-white/[0.08]'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-tooltip="复制节点"
            data-tooltip-side="top"
            aria-label="复制节点"
            onClick={() => onDuplicateNode(node.id)}
            className={iconBtnClass}
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-tooltip="下载图片"
            data-tooltip-side="top"
            aria-label="下载图片"
            onClick={handleDownloadImage}
            className={iconBtnClass}
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          <span className="w-px h-4 bg-white/[0.08] mx-0.5" aria-hidden="true" />

          <button
            type="button"
            data-tooltip="删除节点"
            data-tooltip-side="top"
            aria-label="删除节点"
            onClick={() => onDeleteNode(node.id)}
            className={dangerBtnClass}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Text Node */}
      {node.type === 'text' && (
        <div className={barClass}>
          <button
            type="button"
            data-tooltip="卡片底色"
            data-tooltip-side="top"
            aria-label="卡片底色"
            onClick={() => {
              setShowColorMenu((v) => !v);
              setShowTagInput(false);
            }}
            className={iconBtnClass}
          >
            <span
              className="w-4 h-4 rounded-[5px] border border-white/25"
              style={{
                backgroundColor:
                  node.data.noteColor && node.data.noteColor !== '#232326'
                    ? node.data.noteColor
                    : '#151519',
              }}
            />
          </button>

          <span className="w-px h-4 bg-white/[0.08] mx-0.5" aria-hidden="true" />

          <button
            type="button"
            data-tooltip="管理标签"
            data-tooltip-side="top"
            aria-label="管理标签"
            onClick={() => {
              setShowTagInput((v) => !v);
              setShowColorMenu(false);
            }}
            className={`w-8 h-8 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer ${
              showTagInput ? 'bg-[#5E8BFF]/20 text-[#93B4FF]' : 'text-zinc-300 hover:bg-white/[0.08]'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-tooltip="复制文本节点"
            data-tooltip-side="top"
            aria-label="复制文本节点"
            onClick={() => onDuplicateNode(node.id)}
            className={iconBtnClass}
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-tooltip="全屏富文本编辑"
            data-tooltip-side="top"
            aria-label="全屏富文本编辑"
            onClick={() => onOpenTextEditor(node.id)}
            className={iconBtnClass}
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-tooltip="删除节点"
            data-tooltip-side="top"
            aria-label="删除节点"
            onClick={() => onDeleteNode(node.id)}
            className={dangerBtnClass}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          {showColorMenu && (
            <div className="absolute bottom-12 left-0 flex items-center gap-1.5 p-1.5 rounded-[11px] obsidian-popover">
              {NOTE_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  data-tooltip={c.name}
                  data-tooltip-side="top"
                  aria-label={c.name}
                  onClick={() => {
                    onUpdateNode(node.id, (prev) => ({
                      ...prev,
                      data: { ...prev.data, noteColor: c.hex },
                    }));
                    setShowColorMenu(false);
                  }}
                  style={{ backgroundColor: c.hex }}
                  className={`w-6 h-6 rounded-[6px] border cursor-pointer transition-transform hover:scale-110 ${
                    node.data.noteColor === c.hex
                      ? 'border-[#7AA2FF] scale-110'
                      : 'border-white/20'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Annotation / Sticky Note Node */}
      {isAnnotation && annotationPreset && (
        <div className={barClass}>
          <div className="flex items-center gap-1.5 px-1.5">
            {ANNOTATION_COLORS.map((c) => {
              const active = annotationPreset.hex.toLowerCase() === c.hex.toLowerCase();
              return (
                <button
                  key={c.hex}
                  type="button"
                  data-tooltip={c.name}
                  data-tooltip-side="top"
                  aria-label={`切换配色：${c.name}`}
                  aria-pressed={active}
                  onClick={() => {
                    onUpdateNode(
                      node.id,
                      (prev) => ({
                        ...prev,
                        data: { ...prev.data, noteColor: c.hex },
                      }),
                      { historyLabel: `切换注释为${c.name}` }
                    );
                    setShowColorMenu(false);
                  }}
                  style={{ backgroundColor: c.hex }}
                  className={`w-5 h-5 rounded-[6px] border cursor-pointer transition-transform hover:scale-110 ${
                    active
                      ? 'border-[#7AA2FF] ring-2 ring-[#5E8BFF]/70 scale-110'
                      : 'border-black/30 opacity-90 hover:opacity-100'
                  }`}
                />
              );
            })}

            <button
              type="button"
              data-tooltip="自定义颜色"
              data-tooltip-side="top"
              aria-label="自定义注释颜色"
              aria-expanded={showColorMenu}
              onClick={() => {
                setCustomHexDraft(annotationPreset.hex);
                setShowColorMenu((v) => !v);
                setShowFontMenu(false);
                setShowTagInput(false);
              }}
              style={{
                background:
                  'conic-gradient(from 0deg, #ef4444, #f59e0b, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ef4444)',
              }}
              className={`relative w-5 h-5 rounded-[6px] border cursor-pointer transition-transform hover:scale-110 flex items-center justify-center ${
                isCustomAnnotationColor || showColorMenu
                  ? 'border-[#7AA2FF] ring-2 ring-[#5E8BFF]/70 scale-110'
                  : 'border-white/25'
              }`}
            >
              {isCustomAnnotationColor && (
                <span
                  className="w-2 h-2 rounded-[3px] border border-white/85 shadow"
                  style={{ backgroundColor: annotationPreset.hex }}
                />
              )}
            </button>
          </div>

          <span className="w-px h-4 bg-white/[0.08] mx-0.5" aria-hidden="true" />

          <button
            type="button"
            data-tooltip="切换注释字号"
            data-tooltip-side="top"
            onClick={() => {
              setShowFontMenu((v) => !v);
              setShowColorMenu(false);
              setShowTagInput(false);
            }}
            className={`h-8 px-2.5 rounded-[8px] flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              showFontMenu ? 'bg-[#5E8BFF]/20 text-[#93B4FF]' : 'hover:bg-white/[0.08] text-zinc-200'
            }`}
          >
            <Type className="w-3.5 h-3.5" />
            <span>
              {annotationFontSize === 'sm'
                ? '小号'
                : annotationFontSize === 'lg'
                ? '大号'
                : '标准'}
            </span>
          </button>

          <span className="w-px h-4 bg-white/[0.08] mx-0.5" aria-hidden="true" />

          <button
            type="button"
            data-tooltip="管理标签"
            data-tooltip-side="top"
            aria-label="管理标签"
            onClick={() => {
              setShowTagInput((v) => !v);
              setShowColorMenu(false);
              setShowFontMenu(false);
            }}
            className={`w-8 h-8 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer ${
              showTagInput ? 'bg-[#5E8BFF]/20 text-[#93B4FF]' : 'text-zinc-300 hover:bg-white/[0.08]'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-tooltip="复制注释"
            data-tooltip-side="top"
            aria-label="复制注释"
            onClick={() => onDuplicateNode(node.id)}
            className={iconBtnClass}
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-tooltip="删除注释"
            data-tooltip-side="top"
            aria-label="删除注释"
            onClick={() => onDeleteNode(node.id)}
            className={dangerBtnClass}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          {showColorMenu && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const normalized = customHexDraft.startsWith('#')
                  ? customHexDraft.trim()
                  : `#${customHexDraft.trim()}`;
                if (/^#[0-9a-fA-F]{6}$/.test(normalized)) {
                  onUpdateNode(
                    node.id,
                    (prev) => ({
                      ...prev,
                      data: { ...prev.data, noteColor: normalized.toUpperCase() },
                    }),
                    { historyLabel: '自定义注释颜色' }
                  );
                  setShowColorMenu(false);
                }
              }}
              className="absolute bottom-12 left-0 w-56 p-2.5 rounded-[14px] obsidian-popover space-y-2"
            >
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>自定义便签颜色</span>
                <span className="font-mono-tabular text-zinc-300">
                  {annotationPreset.hex.toUpperCase()}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <label
                  data-tooltip="打开色盘取色"
                  data-tooltip-side="top"
                  className="relative w-8 h-8 rounded-[7px] border border-white/20 overflow-hidden cursor-pointer shrink-0 shadow-inner"
                  style={{
                    backgroundColor: /^#[0-9a-fA-F]{6}$/.test(customHexDraft)
                      ? customHexDraft
                      : annotationPreset.hex,
                  }}
                >
                  <input
                    type="color"
                    aria-label="选择自定义颜色"
                    value={
                      /^#[0-9a-fA-F]{6}$/.test(customHexDraft)
                        ? customHexDraft
                        : annotationPreset.hex
                    }
                    onChange={(e) => {
                      const nextHex = e.target.value.toUpperCase();
                      setCustomHexDraft(nextHex);
                      onUpdateNode(
                        node.id,
                        (prev) => ({
                          ...prev,
                          data: { ...prev.data, noteColor: nextHex },
                        }),
                        { historyLabel: '自定义注释颜色' }
                      );
                    }}
                    className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
                  />
                </label>
                <input
                  type="text"
                  value={customHexDraft}
                  onChange={(e) => setCustomHexDraft(e.target.value)}
                  placeholder="#FEF08A"
                  maxLength={7}
                  className="flex-1 min-w-0 px-2 py-1 text-xs font-mono-tabular bg-black/45 border border-white/10 rounded-[7px] text-zinc-100 outline-none focus:border-[#5E8BFF] uppercase"
                />
                <button
                  type="submit"
                  disabled={!/^#?[0-9a-fA-F]{6}$/.test(customHexDraft.trim())}
                  className="px-2.5 py-1 text-xs bg-[#5E8BFF] disabled:opacity-40 text-white rounded-[7px] hover:bg-[#7098FF] cursor-pointer whitespace-nowrap shrink-0"
                >
                  应用
                </button>
              </div>
            </form>
          )}

          {showFontMenu && (
            <div className="absolute bottom-12 left-1/2 -translate-x-1/2 flex items-center gap-1 p-1.5 rounded-[12px] obsidian-popover">
              {(
                [
                  { id: 'sm', label: '小号 13px' },
                  { id: 'md', label: '标准 15px' },
                  { id: 'lg', label: '大号 18px' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onUpdateNode(
                      node.id,
                      (prev) => ({
                        ...prev,
                        data: { ...prev.data, annotationFontSize: opt.id },
                      }),
                      { historyLabel: '调整注释字号' }
                    );
                    setShowFontMenu(false);
                  }}
                  className={`px-2.5 py-1 rounded-[7px] text-xs whitespace-nowrap cursor-pointer transition-colors ${
                    annotationFontSize === opt.id
                      ? 'bg-[#5E8BFF] text-white font-medium'
                      : 'text-zinc-300 hover:bg-white/[0.08]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Video Node */}
      {node.type === 'video' && (
        <div className={barClass}>
          {hasVideo && (node.data.videoGroup?.length ?? 0) > 1 && onExpandImageGroup && (
            <>
              <button
                type="button"
                data-tooltip="横向展开查看全部视频"
                data-tooltip-side="top"
                onClick={() => {
                  setShowTagInput(false);
                  onExpandImageGroup(node.id);
                }}
                className="h-8 flex items-center gap-1.5 px-2.5 rounded-[8px] hover:bg-[#5E8BFF]/18 text-xs font-medium text-[#9DBBFF] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <GalleryHorizontalEnd className="w-3.5 h-3.5" />
                <span>展开组</span>
              </button>
              <span className="w-px h-4 bg-white/[0.08] mx-0.5" aria-hidden="true" />
            </>
          )}
          {(!hasVideo || isUploadedMedia) && (
            <button
              type="button"
              data-tooltip={hasVideo ? '替换视频' : '上传视频'}
              data-tooltip-side="top"
              aria-label={hasVideo ? '替换视频' : '上传视频'}
              onClick={() => fileInputRef.current?.click()}
              className={iconBtnClass}
            >
              <Upload className="w-3.5 h-3.5" />
            </button>
          )}
          {hasVideo && (
            <>
              <button
                type="button"
                data-tooltip={isVideoPlaying ? '暂停' : '播放'}
                data-tooltip-side="top"
                aria-label={isVideoPlaying ? '暂停' : '播放'}
                onClick={() => onToggleVideoPlay(node.id)}
                className={iconBtnClass}
              >
                {isVideoPlaying ? (
                  <Pause className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5 translate-x-[0.5px]" />
                )}
              </button>
              <button
                type="button"
                disabled={isVideoDownloading}
                data-tooltip={isVideoDownloading ? '正在导出视频' : '下载视频'}
                data-tooltip-side="top"
                aria-label={isVideoDownloading ? '正在导出视频' : '下载视频'}
                onClick={() => onDownloadVideo(node.id)}
                className={`${iconBtnClass} disabled:opacity-65 disabled:cursor-wait`}
              >
                {isVideoDownloading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#8FB0FF]" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
              </button>
            </>
          )}
          <span className="w-px h-4 bg-white/[0.08] mx-0.5" aria-hidden="true" />
          <button
            type="button"
            data-tooltip="管理标签"
            data-tooltip-side="top"
            aria-label="管理标签"
            onClick={() => setShowTagInput((v) => !v)}
            className={`w-8 h-8 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer ${
              showTagInput ? 'bg-[#5E8BFF]/20 text-[#93B4FF]' : 'text-zinc-300 hover:bg-white/[0.08]'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-tooltip="复制节点"
            data-tooltip-side="top"
            aria-label="复制节点"
            onClick={() => onDuplicateNode(node.id)}
            className={iconBtnClass}
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-tooltip="删除节点"
            data-tooltip-side="top"
            aria-label="删除节点"
            onClick={() => onDeleteNode(node.id)}
            className={dangerBtnClass}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Container / Group Node */}
      {isContainer && (
        <div className={barClass}>
          <button
            type="button"
            data-tooltip={isCollapsedContainer ? '展开分组' : '折叠分组'}
            data-tooltip-side="top"
            onClick={() => onToggleCollapse(node.id)}
            className="h-8 flex items-center gap-1.5 px-2.5 rounded-[8px] hover:bg-white/[0.08] text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            {isCollapsedContainer ? (
              <>
                <ChevronsUpDown className="w-3.5 h-3.5 text-[#7AA2FF]" />
                <span>展开</span>
              </>
            ) : (
              <>
                <ChevronsDownUp className="w-3.5 h-3.5 text-zinc-400" />
                <span>折叠</span>
              </>
            )}
          </button>
          <button
            type="button"
            data-tooltip="解散分组"
            data-tooltip-side="top"
            onClick={() => onUngroup(node.id)}
            className="h-8 flex items-center gap-1.5 px-2.5 rounded-[8px] hover:bg-white/[0.08] text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            <Ungroup className="w-3.5 h-3.5 text-zinc-400" />
            <span>解散</span>
          </button>

          <span className="w-px h-4 bg-white/[0.08] mx-0.5" aria-hidden="true" />

          <button
            type="button"
            data-tooltip="管理分组标签"
            data-tooltip-side="top"
            aria-label="管理分组标签"
            onClick={() => setShowTagInput((v) => !v)}
            className={`w-8 h-8 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer ${
              showTagInput ? 'bg-[#5E8BFF]/20 text-[#93B4FF]' : 'text-zinc-300 hover:bg-white/[0.08]'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-tooltip="复制分组"
            data-tooltip-side="top"
            aria-label="复制分组"
            onClick={() => onDuplicateNode(node.id)}
            className={iconBtnClass}
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-tooltip="删除分组及内部节点"
            data-tooltip-side="top"
            aria-label="删除分组及内部节点"
            onClick={() => onDeleteNode(node.id)}
            className={dangerBtnClass}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Upward Color-Coded Tag Selector & Creator Popover */}
      {showTagInput && (
        <div className="absolute bottom-12 left-1/2 -translate-x-1/2 w-[256px] p-2.5 rounded-[14px] obsidian-popover space-y-2">
          {tagCatalog.length > 0 && (
            <div className="max-h-[140px] overflow-y-auto space-y-0.5">
              {tagCatalog.map((tag) => {
                const assigned = nodeTags.includes(tag.name);
                const cStyle = getTagColorStyle(tag.color);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => onToggleNodeTag(node.id, tag.name, tag.color)}
                    className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-[7px] text-xs transition-colors cursor-pointer ${
                      assigned
                        ? 'bg-[#5E8BFF]/14 text-zinc-100'
                        : 'text-zinc-300 hover:bg-white/[0.06]'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: cStyle.hex }}
                    />
                    <span className="truncate flex-1 text-left">{tag.name}</span>
                    {assigned && <Check className="w-3.5 h-3.5 text-[#7AA2FF] shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}

          <form
            onSubmit={handleAddTag}
            className={`space-y-1.5 ${tagCatalog.length > 0 ? 'pt-2 border-t border-white/[0.07]' : ''}`}
          >
            <div className="flex items-center gap-1.5">
              <input
                autoFocus
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                placeholder="输入新标签回车..."
                className="flex-1 min-w-0 px-2.5 py-1 text-xs bg-black/45 border border-white/10 rounded-[7px] text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-[#5E8BFF]"
              />
              <button
                type="submit"
                disabled={!tagDraft.trim()}
                className="px-2.5 py-1 text-xs bg-[#5E8BFF] disabled:opacity-40 text-white rounded-[7px] hover:bg-[#7098FF] cursor-pointer whitespace-nowrap shrink-0"
              >
                添加
              </button>
            </div>
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[11px] text-zinc-500">配色</span>
              <div className="flex items-center gap-1.5">
                {TAG_COLOR_ORDER.map((cId) => {
                  const palette = TAG_COLOR_PALETTE[cId];
                  const active = tagDraftColor === cId;
                  return (
                    <button
                      key={cId}
                      type="button"
                      data-tooltip={palette.name}
                      data-tooltip-side="top"
                      aria-label={palette.name}
                      onClick={() => setTagDraftColor(cId)}
                      style={{ backgroundColor: palette.hex }}
                      className={`w-3.5 h-3.5 rounded-full cursor-pointer transition-transform ${
                        active
                          ? 'ring-2 ring-white ring-offset-1 ring-offset-[#16161C] scale-110'
                          : 'opacity-75 hover:opacity-100'
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
