import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  Crop,
  FlipHorizontal2,
  FlipVertical2,
  History,
  Loader2,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { CanvasNode, ImageFilterOption } from '../types/canvas';

export interface ImageEditBakeResult {
  blob: Blob;
  naturalWidth: number;
  naturalHeight: number;
}

interface ImageEditorModalProps {
  node: CanvasNode;
  onClose: () => void;
  onApplyEdit: (nodeId: string, result: ImageEditBakeResult) => Promise<void> | void;
  onRestoreOriginal: (nodeId: string) => Promise<void> | void;
}

type CropRatioId = 'free' | 'original' | '1:1' | '16:9' | '9:16' | '4:3' | '3:4';
type CropHandle = 'move' | 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const FILTER_CSS: Record<ImageFilterOption, string> = {
  none: 'none',
  mono: 'grayscale(100%) contrast(1.08)',
  warm: 'sepia(24%) saturate(1.18) brightness(1.03)',
  cinema: 'contrast(1.15) saturate(0.88) brightness(0.96)',
  vivid: 'saturate(1.35) contrast(1.08)',
};

const FILTER_OPTIONS: { id: ImageFilterOption; label: string; swatch: string }[] = [
  { id: 'none', label: '原图', swatch: 'linear-gradient(135deg, #4f6d9a, #c79a6b)' },
  { id: 'mono', label: '黑白', swatch: 'linear-gradient(135deg, #27272a, #d4d4d8)' },
  { id: 'warm', label: '暖金', swatch: 'linear-gradient(135deg, #92542b, #e7b973)' },
  { id: 'cinema', label: '电影', swatch: 'linear-gradient(135deg, #1d3a4b, #9a6d49)' },
  { id: 'vivid', label: '鲜明', swatch: 'linear-gradient(135deg, #2563eb, #f97316)' },
];

const RATIO_PRESETS: { id: CropRatioId; label: string; value: number | null }[] = [
  { id: 'free', label: '自由', value: null },
  { id: 'original', label: '原图', value: -1 },
  { id: '1:1', label: '1:1', value: 1 },
  { id: '16:9', label: '16:9', value: 16 / 9 },
  { id: '9:16', label: '9:16', value: 9 / 16 },
  { id: '4:3', label: '4:3', value: 4 / 3 },
  { id: '3:4', label: '3:4', value: 3 / 4 },
];

const MAX_EXPORT_EDGE = 2048;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function normalizeAngle(deg: number): number {
  let next = ((deg + 180) % 360 + 360) % 360 - 180;
  if (next === -180 && deg > 0) next = 180;
  return Math.round(next);
}

function getRotatedBounds(nw: number, nh: number, rotationDeg: number) {
  const rad = (rotationDeg * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(rad));
  const absSin = Math.abs(Math.sin(rad));
  return {
    rotW: Math.max(1, nw * absCos + nh * absSin),
    rotH: Math.max(1, nw * absSin + nh * absCos),
    rad,
  };
}

function fitCenteredCropForRatio(rotW: number, rotH: number, targetRatio: number): CropRect {
  const containerRatio = rotW / Math.max(1, rotH);
  if (containerRatio > targetRatio) {
    const w = clamp((targetRatio * rotH) / rotW, 0.05, 1);
    return { x: (1 - w) / 2, y: 0, w, h: 1 };
  }
  const h = clamp(rotW / (targetRatio * rotH), 0.05, 1);
  return { x: 0, y: (1 - h) / 2, w: 1, h };
}

export const ImageEditorModal: React.FC<ImageEditorModalProps> = ({
  node,
  onClose,
  onApplyEdit,
  onRestoreOriginal,
}) => {
  const initialEdits = node.data.imageEdits ?? {
    filter: 'none' as ImageFilterOption,
    rotation: 0,
    flipH: false,
    flipV: false,
  };

  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [rotation, setRotation] = useState<number>(() => normalizeAngle(initialEdits.rotation || 0));
  const [flipH, setFlipH] = useState<boolean>(Boolean(initialEdits.flipH));
  const [flipV, setFlipV] = useState<boolean>(Boolean(initialEdits.flipV));
  const [filter, setFilter] = useState<ImageFilterOption>(initialEdits.filter || 'none');
  const [ratioId, setRatioId] = useState<CropRatioId>('free');
  const [crop, setCrop] = useState<CropRect>({ x: 0, y: 0, w: 1, h: 1 });
  const [isApplying, setIsApplying] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [activeHandle, setActiveHandle] = useState<CropHandle | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const cropBoxRef = useRef<HTMLDivElement | null>(null);
  const scrimTopRef = useRef<HTMLDivElement | null>(null);
  const scrimBottomRef = useRef<HTMLDivElement | null>(null);
  const scrimLeftRef = useRef<HTMLDivElement | null>(null);
  const scrimRightRef = useRef<HTMLDivElement | null>(null);
  const cropPercentTextRef = useRef<HTMLSpanElement | null>(null);
  const outputDimTextRef = useRef<HTMLSpanElement | null>(null);
  const cropRef = useRef<CropRect>(crop);
  cropRef.current = crop;
  const [stageSize, setStageSize] = useState({ width: 640, height: 520 });

  const hasOriginalBackup = Boolean(
    node.data.originalImageUrl ||
      node.data.originalImageAssetId ||
      initialEdits.rotation !== 0 ||
      initialEdits.flipH ||
      initialEdits.flipV ||
      initialEdits.filter !== 'none'
  );

  // Close on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isApplying && !isRestoring) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, isApplying, isRestoring]);

  // Observe preview stage dimensions
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const sync = () => {
      setStageSize((prev) =>
        prev.width === el.clientWidth && prev.height === el.clientHeight
          ? prev
          : { width: el.clientWidth, height: el.clientHeight }
      );
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Load current node image for canvas rendering and baking
  useEffect(() => {
    const src = node.data.imageUrl;
    if (!src) {
      setLoadedImg(null);
      setLoadError(true);
      return;
    }

    let cancelled = false;
    setLoadError(false);

    const img = new Image();
    if (/^https?:\/\//i.test(src) && !src.startsWith(window.location.origin)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      if (!cancelled) {
        setLoadedImg(img);
      }
    };
    img.onerror = () => {
      if (!cancelled) {
        setLoadedImg(null);
        setLoadError(true);
      }
    };
    img.src = src;

    return () => {
      cancelled = true;
    };
  }, [node.data.imageUrl]);

  const naturalW = loadedImg?.naturalWidth || node.data.naturalWidth || 1;
  const naturalH = loadedImg?.naturalHeight || node.data.naturalHeight || 1;

  const { rotW, rotH, rad } = useMemo(
    () => getRotatedBounds(naturalW, naturalH, rotation),
    [naturalW, naturalH, rotation]
  );

  const lockedRatioValue = useMemo<number | null>(() => {
    if (ratioId === 'free') return null;
    if (ratioId === 'original') return rotW / Math.max(1, rotH);
    const preset = RATIO_PRESETS.find((r) => r.id === ratioId);
    return preset?.value && preset.value > 0 ? preset.value : null;
  }, [ratioId, rotW, rotH]);

  // Display dimensions of the rotated image canvas fitted cleanly inside the dark stage
  const displayMetrics = useMemo(() => {
    const availW = Math.max(180, stageSize.width - 72);
    const availH = Math.max(180, stageSize.height - 72);
    const scale = Math.min(availW / rotW, availH / rotH);
    const dispW = Math.max(1, Math.round(rotW * scale));
    const dispH = Math.max(1, Math.round(rotH * scale));
    return { dispW, dispH, scale };
  }, [stageSize.width, stageSize.height, rotW, rotH]);

  // Live output pixel dimensions preview
  const outputDimensions = useMemo(() => {
    const cropW = Math.max(1, crop.w * rotW);
    const cropH = Math.max(1, crop.h * rotH);
    const exportScale = Math.min(1, MAX_EXPORT_EDGE / Math.max(cropW, cropH));
    return {
      width: Math.max(1, Math.round(cropW * exportScale)),
      height: Math.max(1, Math.round(cropH * exportScale)),
    };
  }, [crop.w, crop.h, rotW, rotH]);

  const applyCropVisuals = useCallback(
    (next: CropRect) => {
      const leftPct = next.x * 100;
      const topPct = next.y * 100;
      const widthPct = next.w * 100;
      const heightPct = next.h * 100;
      const bottomTopPct = topPct + heightPct;
      const rightLeftPct = leftPct + widthPct;

      if (cropBoxRef.current) {
        cropBoxRef.current.style.left = `${leftPct}%`;
        cropBoxRef.current.style.top = `${topPct}%`;
        cropBoxRef.current.style.width = `${widthPct}%`;
        cropBoxRef.current.style.height = `${heightPct}%`;
      }
      if (scrimTopRef.current) {
        scrimTopRef.current.style.height = `${topPct}%`;
      }
      if (scrimBottomRef.current) {
        scrimBottomRef.current.style.top = `${bottomTopPct}%`;
      }
      if (scrimLeftRef.current) {
        scrimLeftRef.current.style.top = `${topPct}%`;
        scrimLeftRef.current.style.height = `${heightPct}%`;
        scrimLeftRef.current.style.width = `${leftPct}%`;
      }
      if (scrimRightRef.current) {
        scrimRightRef.current.style.top = `${topPct}%`;
        scrimRightRef.current.style.height = `${heightPct}%`;
        scrimRightRef.current.style.left = `${rightLeftPct}%`;
      }
      if (cropPercentTextRef.current) {
        cropPercentTextRef.current.textContent = `${Math.round(widthPct)}% × ${Math.round(heightPct)}%`;
      }
      if (outputDimTextRef.current) {
        const cropW = Math.max(1, next.w * rotW);
        const cropH = Math.max(1, next.h * rotH);
        const exportScale = Math.min(1, MAX_EXPORT_EDGE / Math.max(cropW, cropH));
        outputDimTextRef.current.textContent = `输出 ${Math.max(1, Math.round(cropW * exportScale))} × ${Math.max(1, Math.round(cropH * exportScale))} px`;
      }
    },
    [rotW, rotH]
  );

  useEffect(() => {
    applyCropVisuals(crop);
  }, [crop, applyCropVisuals]);

  const handleSelectRatio = useCallback(
    (nextId: CropRatioId) => {
      setRatioId(nextId);
      if (nextId === 'free') return;
      if (nextId === 'original') {
        setCrop({ x: 0, y: 0, w: 1, h: 1 });
        return;
      }
      const preset = RATIO_PRESETS.find((r) => r.id === nextId);
      if (preset?.value && preset.value > 0) {
        setCrop(fitCenteredCropForRatio(rotW, rotH, preset.value));
      }
    },
    [rotW, rotH]
  );

  const updateRotationValue = useCallback(
    (nextDeg: number) => {
      const normalized = normalizeAngle(nextDeg);
      setRotation(normalized);
      if (ratioId !== 'free') {
        const { rotW: nextRotW, rotH: nextRotH } = getRotatedBounds(naturalW, naturalH, normalized);
        if (ratioId === 'original') {
          setCrop({ x: 0, y: 0, w: 1, h: 1 });
        } else {
          const preset = RATIO_PRESETS.find((r) => r.id === ratioId);
          if (preset?.value && preset.value > 0) {
            setCrop(fitCenteredCropForRatio(nextRotW, nextRotH, preset.value));
          }
        }
      }
    },
    [naturalW, naturalH, ratioId]
  );

  const handleCropPointerDown = (handle: CropHandle, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();

    const { dispW, dispH } = displayMetrics;
    if (dispW <= 1 || dispH <= 1) return;

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const currentCrop = cropRef.current;
    const startRect = {
      left: currentCrop.x * dispW,
      top: currentCrop.y * dispH,
      right: (currentCrop.x + currentCrop.w) * dispW,
      bottom: (currentCrop.y + currentCrop.h) * dispH,
    };
    const startW = startRect.right - startRect.left;
    const startH = startRect.bottom - startRect.top;
    const startCx = (startRect.left + startRect.right) / 2;
    const startCy = (startRect.top + startRect.bottom) / 2;
    const minPx = Math.min(36, dispW * 0.25, dispH * 0.25);

    let pendingCrop: CropRect = currentCrop;
    let rafId = 0;

    setActiveHandle(handle);

    const computeNextCrop = (dx: number, dy: number): CropRect => {
      if (handle === 'move') {
        const nextLeft = clamp(startRect.left + dx, 0, dispW - startW);
        const nextTop = clamp(startRect.top + dy, 0, dispH - startH);
        return {
          x: nextLeft / dispW,
          y: nextTop / dispH,
          w: startW / dispW,
          h: startH / dispH,
        };
      }

      if (!lockedRatioValue) {
        let left = startRect.left;
        let top = startRect.top;
        let right = startRect.right;
        let bottom = startRect.bottom;

        if (handle.includes('w')) left = clamp(startRect.left + dx, 0, startRect.right - minPx);
        if (handle.includes('e')) right = clamp(startRect.right + dx, startRect.left + minPx, dispW);
        if (handle.includes('n')) top = clamp(startRect.top + dy, 0, startRect.bottom - minPx);
        if (handle.includes('s')) bottom = clamp(startRect.bottom + dy, startRect.top + minPx, dispH);

        return {
          x: left / dispW,
          y: top / dispH,
          w: (right - left) / dispW,
          h: (bottom - top) / dispH,
        };
      }

      const R = lockedRatioValue;
      const minW = Math.max(minPx, minPx * R);

      if (handle === 'se' || handle === 'sw' || handle === 'ne' || handle === 'nw') {
        const anchorX = handle.includes('w') ? startRect.right : startRect.left;
        const anchorY = handle.includes('n') ? startRect.bottom : startRect.top;
        const dirX = handle.includes('w') ? -1 : 1;
        const dirY = handle.includes('n') ? -1 : 1;

        const maxW = dirX > 0 ? dispW - anchorX : anchorX;
        const maxH = dirY > 0 ? dispH - anchorY : anchorY;
        const maxAllowedW = Math.min(maxW, maxH * R);

        const rawW = startW + dirX * dx;
        const rawH = startH + dirY * dy;
        const desiredW = Math.abs(dx) >= Math.abs(dy * R) ? rawW : rawH * R;
        const finalW = clamp(desiredW, Math.min(minW, maxAllowedW), maxAllowedW);
        const finalH = finalW / R;

        const left = dirX > 0 ? anchorX : anchorX - finalW;
        const top = dirY > 0 ? anchorY : anchorY - finalH;
        return {
          x: clamp(left, 0, dispW - finalW) / dispW,
          y: clamp(top, 0, dispH - finalH) / dispH,
          w: finalW / dispW,
          h: finalH / dispH,
        };
      }

      if (handle === 'e' || handle === 'w') {
        const anchorX = handle === 'w' ? startRect.right : startRect.left;
        const dirX = handle === 'w' ? -1 : 1;
        const maxW = Math.min(dirX > 0 ? dispW - anchorX : anchorX, dispH * R);
        const rawW = startW + dirX * dx;
        const finalW = clamp(rawW, Math.min(minW, maxW), maxW);
        const finalH = finalW / R;
        const left = dirX > 0 ? anchorX : anchorX - finalW;
        const top = clamp(startCy - finalH / 2, 0, dispH - finalH);
        return {
          x: clamp(left, 0, dispW - finalW) / dispW,
          y: top / dispH,
          w: finalW / dispW,
          h: finalH / dispH,
        };
      }

      const anchorY = handle === 'n' ? startRect.bottom : startRect.top;
      const dirY = handle === 'n' ? -1 : 1;
      const maxH = Math.min(dirY > 0 ? dispH - anchorY : anchorY, dispW / R);
      const minH = minW / R;
      const rawH = startH + dirY * dy;
      const finalH = clamp(rawH, Math.min(minH, maxH), maxH);
      const finalW = finalH * R;
      const top = dirY > 0 ? anchorY : anchorY - finalH;
      const left = clamp(startCx - finalW / 2, 0, dispW - finalW);
      return {
        x: left / dispW,
        y: clamp(top, 0, dispH - finalH) / dispH,
        w: finalW / dispW,
        h: finalH / dispH,
      };
    };

    const handleMove = (moveEvt: PointerEvent) => {
      pendingCrop = computeNextCrop(moveEvt.clientX - startClientX, moveEvt.clientY - startClientY);
      cropRef.current = pendingCrop;
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        applyCropVisuals(pendingCrop);
      });
    };

    const handleUp = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      applyCropVisuals(pendingCrop);
      setCrop(pendingCrop);
      setActiveHandle(null);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const handleResetParams = () => {
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
    setFilter('none');
    setRatioId('free');
    setCrop({ x: 0, y: 0, w: 1, h: 1 });
  };

  const handleConfirmApply = async () => {
    if (!loadedImg || isApplying) return;
    setIsApplying(true);

    try {
      const cropX = crop.x * rotW;
      const cropY = crop.y * rotH;
      const cropW = Math.max(1, crop.w * rotW);
      const cropH = Math.max(1, crop.h * rotH);
      const exportScale = Math.min(1, MAX_EXPORT_EDGE / Math.max(cropW, cropH));
      const outW = Math.max(1, Math.round(cropW * exportScale));
      const outH = Math.max(1, Math.round(cropH * exportScale));

      const offscreen = document.createElement('canvas');
      offscreen.width = outW;
      offscreen.height = outH;
      const ctx = offscreen.getContext('2d');
      if (!ctx) throw new Error('Canvas context unavailable');

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.filter = FILTER_CSS[filter];
      ctx.scale(exportScale, exportScale);
      ctx.translate(-cropX, -cropY);
      ctx.translate(rotW / 2, rotH / 2);
      ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
      ctx.rotate(rad);
      ctx.drawImage(loadedImg, -naturalW / 2, -naturalH / 2, naturalW, naturalH);

      const hasArbitraryAngle = Math.abs(rotation % 90) > 0.01;
      const mimeType = hasArbitraryAngle ? 'image/png' : 'image/jpeg';
      const quality = hasArbitraryAngle ? undefined : 0.92;

      const blob = await new Promise<Blob | null>((resolve) => {
        offscreen.toBlob((result) => resolve(result), mimeType, quality);
      });

      if (!blob) throw new Error('Failed to encode edited image');

      await onApplyEdit(node.id, {
        blob,
        naturalWidth: outW,
        naturalHeight: outH,
      });
      onClose();
    } catch {
      setIsApplying(false);
    }
  };

  const handleRestoreClick = async () => {
    if (isRestoring || isApplying) return;
    setIsRestoring(true);
    try {
      await onRestoreOriginal(node.id);
      onClose();
    } catch {
      setIsRestoring(false);
    }
  };

  const isDirty =
    rotation !== 0 ||
    flipH ||
    flipV ||
    filter !== 'none' ||
    crop.x > 0.001 ||
    crop.y > 0.001 ||
    crop.w < 0.999 ||
    crop.h < 0.999;

  return (
    <motion.div
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.14 }}
      onClick={() => {
        if (!isApplying && !isRestoring) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/86 flex items-center justify-center p-4 sm:p-6 select-none"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.98, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.98, y: 6 }}
        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[1060px] h-[min(740px,88vh)] rounded-[16px] obsidian-popover overflow-hidden flex flex-col text-zinc-100"
      >
        {/* Top Bar */}
        <div className="h-[52px] shrink-0 px-5 border-b border-white/[0.07] bg-[#131318] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-[8px] bg-[#5E8BFF]/14 border border-[#5E8BFF]/30 text-[#8FB0FF] flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </div>
            <span className="text-[14px] font-semibold tracking-tight text-zinc-100 whitespace-nowrap">
              编辑图片
            </span>
            <span className="text-zinc-600" aria-hidden="true">
              /
            </span>
            <span className="text-xs text-zinc-400 truncate max-w-[220px]">{node.title}</span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {loadedImg && (
              <div className="flex items-center gap-2 text-[11.5px] font-mono-tabular text-zinc-400">
                <span ref={outputDimTextRef}>
                  输出 {outputDimensions.width} × {outputDimensions.height} px
                </span>
                {rotation !== 0 && (
                  <>
                    <span className="text-zinc-600">·</span>
                    <span className="text-[#8FB0FF]">
                      {rotation > 0 ? `+${rotation}°` : `${rotation}°`}
                    </span>
                  </>
                )}
              </div>
            )}
            <button
              type="button"
              aria-label="关闭图片编辑器"
              onClick={onClose}
              disabled={isApplying || isRestoring}
              className="w-8 h-8 rounded-[8px] hover:bg-white/[0.08] text-zinc-400 hover:text-zinc-100 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Workspace Split */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          {/* Left Interactive Canvas & Crop Stage */}
          <div
            ref={stageRef}
            className="flex-1 min-w-0 min-h-[260px] bg-[#09090C] relative flex items-center justify-center overflow-hidden p-8"
          >
            {loadError ? (
              <div className="text-xs text-zinc-500">图片加载失败，无法进入编辑模式</div>
            ) : !loadedImg ? (
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Loader2 className="w-4 h-4 animate-spin text-[#7AA2FF]" />
                <span>正在载入画布图像...</span>
              </div>
            ) : (
              <div
                style={{
                  width: displayMetrics.dispW,
                  height: displayMetrics.dispH,
                  backgroundImage:
                    'linear-gradient(45deg, #141418 25%, transparent 25%), linear-gradient(-45deg, #141418 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #141418 75%), linear-gradient(-45deg, transparent 75%, #141418 75%)',
                  backgroundSize: '16px 16px',
                  backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                }}
                className="relative bg-[#0E0E12] shadow-[0_24px_64px_rgba(0,0,0,0.85)] ring-1 ring-white/[0.1]"
              >
                {/* GPU-composited image preview (zero CPU canvas redraw while editing) */}
                <div className="absolute inset-0 overflow-hidden pointer-events-none">
                  <img
                    src={node.data.imageUrl}
                    alt={node.title}
                    draggable={false}
                    style={{
                      width: naturalW * displayMetrics.scale,
                      height: naturalH * displayMetrics.scale,
                      filter: FILTER_CSS[filter],
                      transform: `translate3d(-50%, -50%, 0) scale(${flipH ? -1 : 1}, ${flipV ? -1 : 1}) rotate(${rotation}deg)`,
                      transformOrigin: 'center',
                    }}
                    className="absolute left-1/2 top-1/2 max-w-none max-h-none select-none will-change-transform"
                  />
                </div>

                {/* Lightweight 4-rectangle dark scrim replacing expensive 9999px box-shadow */}
                <div className="absolute inset-0 overflow-hidden pointer-events-none">
                  <div
                    ref={scrimTopRef}
                    style={{ top: 0, left: 0, right: 0, height: `${crop.y * 100}%` }}
                    className="absolute bg-[#060609]/72"
                  />
                  <div
                    ref={scrimBottomRef}
                    style={{ top: `${(crop.y + crop.h) * 100}%`, left: 0, right: 0, bottom: 0 }}
                    className="absolute bg-[#060609]/72"
                  />
                  <div
                    ref={scrimLeftRef}
                    style={{
                      top: `${crop.y * 100}%`,
                      height: `${crop.h * 100}%`,
                      left: 0,
                      width: `${crop.x * 100}%`,
                    }}
                    className="absolute bg-[#060609]/72"
                  />
                  <div
                    ref={scrimRightRef}
                    style={{
                      top: `${crop.y * 100}%`,
                      height: `${crop.h * 100}%`,
                      left: `${(crop.x + crop.w) * 100}%`,
                      right: 0,
                    }}
                    className="absolute bg-[#060609]/72"
                  />
                </div>

                {/* Crop Frame Overlay */}
                <div className="absolute inset-0 overflow-hidden">
                  <div
                    ref={cropBoxRef}
                    onPointerDown={(e) => handleCropPointerDown('move', e)}
                    style={{
                      left: `${crop.x * 100}%`,
                      top: `${crop.y * 100}%`,
                      width: `${crop.w * 100}%`,
                      height: `${crop.h * 100}%`,
                    }}
                    className={`absolute border border-white/90 touch-none ${
                      activeHandle === 'move' ? 'cursor-grabbing' : 'cursor-move'
                    }`}
                  >
                    {/* Rule-of-Thirds Architectural Grid */}
                    <div className="absolute inset-0 pointer-events-none">
                      <div className="absolute inset-y-0 left-1/3 w-px bg-white/25" />
                      <div className="absolute inset-y-0 left-2/3 w-px bg-white/25" />
                      <div className="absolute inset-x-0 top-1/3 h-px bg-white/25" />
                      <div className="absolute inset-x-0 top-2/3 h-px bg-white/25" />
                    </div>

                    {/* 4 Corner Handles */}
                    <button
                      type="button"
                      aria-label="调整左上裁切角"
                      onPointerDown={(e) => handleCropPointerDown('nw', e)}
                      className="absolute -top-2 -left-2 w-5 h-5 cursor-nwse-resize flex items-start justify-start p-1"
                    >
                      <span className="w-3.5 h-3.5 border-t-[2.5px] border-l-[2.5px] border-white drop-shadow" />
                    </button>
                    <button
                      type="button"
                      aria-label="调整右上裁切角"
                      onPointerDown={(e) => handleCropPointerDown('ne', e)}
                      className="absolute -top-2 -right-2 w-5 h-5 cursor-nesw-resize flex items-start justify-end p-1"
                    >
                      <span className="w-3.5 h-3.5 border-t-[2.5px] border-r-[2.5px] border-white drop-shadow" />
                    </button>
                    <button
                      type="button"
                      aria-label="调整左下裁切角"
                      onPointerDown={(e) => handleCropPointerDown('sw', e)}
                      className="absolute -bottom-2 -left-2 w-5 h-5 cursor-nesw-resize flex items-end justify-start p-1"
                    >
                      <span className="w-3.5 h-3.5 border-b-[2.5px] border-l-[2.5px] border-white drop-shadow" />
                    </button>
                    <button
                      type="button"
                      aria-label="调整右下裁切角"
                      onPointerDown={(e) => handleCropPointerDown('se', e)}
                      className="absolute -bottom-2 -right-2 w-5 h-5 cursor-nwse-resize flex items-end justify-end p-1"
                    >
                      <span className="w-3.5 h-3.5 border-b-[2.5px] border-r-[2.5px] border-white drop-shadow" />
                    </button>

                    {/* 4 Edge Handles */}
                    <button
                      type="button"
                      aria-label="调整上边界"
                      onPointerDown={(e) => handleCropPointerDown('n', e)}
                      className="absolute -top-2 left-1/2 -translate-x-1/2 w-8 h-4 cursor-ns-resize flex items-center justify-center"
                    >
                      <span className="w-5 h-[2.5px] rounded-full bg-white/95 shadow" />
                    </button>
                    <button
                      type="button"
                      aria-label="调整下边界"
                      onPointerDown={(e) => handleCropPointerDown('s', e)}
                      className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-8 h-4 cursor-ns-resize flex items-center justify-center"
                    >
                      <span className="w-5 h-[2.5px] rounded-full bg-white/95 shadow" />
                    </button>
                    <button
                      type="button"
                      aria-label="调整左边界"
                      onPointerDown={(e) => handleCropPointerDown('w', e)}
                      className="absolute -left-2 top-1/2 -translate-y-1/2 w-4 h-8 cursor-ew-resize flex items-center justify-center"
                    >
                      <span className="w-[2.5px] h-5 rounded-full bg-white/95 shadow" />
                    </button>
                    <button
                      type="button"
                      aria-label="调整右边界"
                      onPointerDown={(e) => handleCropPointerDown('e', e)}
                      className="absolute -right-2 top-1/2 -translate-y-1/2 w-4 h-8 cursor-ew-resize flex items-center justify-center"
                    >
                      <span className="w-[2.5px] h-5 rounded-full bg-white/95 shadow" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right Inspector Panel */}
          <div
            data-wheel-scroll="true"
            className="w-full md:w-[304px] shrink-0 border-t md:border-t-0 md:border-l border-white/[0.07] bg-[#121216] overflow-y-auto p-4 space-y-5"
          >
            {/* Section 1: Crop Ratio */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-zinc-300">
                  <Crop className="w-3.5 h-3.5 text-zinc-400" />
                  <span>裁切比例</span>
                </div>
                <span
                  ref={cropPercentTextRef}
                  className="text-[11px] font-mono-tabular text-zinc-500"
                >
                  {Math.round(crop.w * 100)}% × {Math.round(crop.h * 100)}%
                </span>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {RATIO_PRESETS.map((preset) => {
                  const active = ratioId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectRatio(preset.id)}
                      className={`h-8 rounded-[8px] border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#5E8BFF]/18 border-[#5E8BFF]/65 text-[#A6C1FF]'
                          : 'bg-white/[0.03] border-white/[0.07] text-zinc-300 hover:bg-white/[0.07] hover:text-white'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </section>

            <div className="h-px bg-white/[0.06]" />

            {/* Section 2: Fine Rotation */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-zinc-300">
                  <RotateCw className="w-3.5 h-3.5 text-zinc-400" />
                  <span>旋转角度</span>
                </div>
                <span className="text-[11.5px] font-mono-tabular text-zinc-200">
                  {rotation > 0 ? `+${rotation}°` : `${rotation}°`}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => updateRotationValue(rotation - 90)}
                  className="h-8 rounded-[8px] bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] text-xs text-zinc-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-zinc-400" />
                  <span>-90°</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateRotationValue(rotation + 90)}
                  className="h-8 rounded-[8px] bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] text-xs text-zinc-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RotateCw className="w-3.5 h-3.5 text-zinc-400" />
                  <span>+90°</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateRotationValue(0)}
                  disabled={rotation === 0}
                  className="h-8 rounded-[8px] bg-white/[0.03] hover:bg-white/[0.08] disabled:opacity-40 border border-white/[0.07] text-xs text-zinc-300 transition-colors cursor-pointer whitespace-nowrap"
                >
                  归零
                </button>
              </div>

              <div className="space-y-1.5 pt-0.5">
                <div className="relative flex items-center">
                  <span
                    aria-hidden="true"
                    className="absolute left-1/2 -translate-x-1/2 w-px h-2.5 bg-white/25 pointer-events-none"
                  />
                  <input
                    type="range"
                    aria-label="精细旋转角度"
                    min={-180}
                    max={180}
                    step={1}
                    value={rotation}
                    onChange={(e) => {
                      const raw = Number(e.target.value);
                      const snapped = Math.abs(raw) <= 2 ? 0 : raw;
                      updateRotationValue(snapped);
                    }}
                    className="w-full h-1.5 rounded-full bg-white/[0.1] appearance-none cursor-pointer accent-[#5E8BFF]"
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono-tabular text-zinc-500">
                  <span>-180°</span>
                  <span>0°</span>
                  <span>+180°</span>
                </div>
              </div>
            </section>

            <div className="h-px bg-white/[0.06]" />

            {/* Section 3: Horizontal & Vertical Flip */}
            <section className="space-y-2.5">
              <div className="text-[11.5px] font-medium text-zinc-300">画面翻转</div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  aria-pressed={flipH}
                  onClick={() => setFlipH((v) => !v)}
                  className={`h-9 rounded-[8px] border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    flipH
                      ? 'bg-[#5E8BFF]/18 border-[#5E8BFF]/65 text-[#A6C1FF]'
                      : 'bg-white/[0.03] border-white/[0.07] text-zinc-300 hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <FlipHorizontal2 className="w-3.5 h-3.5" />
                  <span>水平翻转</span>
                </button>
                <button
                  type="button"
                  aria-pressed={flipV}
                  onClick={() => setFlipV((v) => !v)}
                  className={`h-9 rounded-[8px] border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    flipV
                      ? 'bg-[#5E8BFF]/18 border-[#5E8BFF]/65 text-[#A6C1FF]'
                      : 'bg-white/[0.03] border-white/[0.07] text-zinc-300 hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <FlipVertical2 className="w-3.5 h-3.5" />
                  <span>垂直翻转</span>
                </button>
              </div>
            </section>

            <div className="h-px bg-white/[0.06]" />

            {/* Section 4: Color Filters */}
            <section className="space-y-2.5">
              <div className="text-[11.5px] font-medium text-zinc-300">色彩滤镜</div>
              <div className="grid grid-cols-5 gap-1.5">
                {FILTER_OPTIONS.map((f) => {
                  const active = filter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFilter(f.id)}
                      className={`p-1.5 rounded-[8px] border flex flex-col items-center gap-1.5 transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#5E8BFF]/16 border-[#5E8BFF]/65 text-[#A6C1FF]'
                          : 'bg-white/[0.03] border-white/[0.07] text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-200'
                      }`}
                    >
                      <span
                        className="w-full h-5 rounded-[5px] border border-white/15"
                        style={{ background: f.swatch }}
                      />
                      <span className="text-[11px] font-medium whitespace-nowrap">{f.label}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        </div>

        {/* Bottom Action Footer */}
        <div className="h-[58px] shrink-0 px-5 border-t border-white/[0.07] bg-[#101014] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetParams}
              disabled={!isDirty || isApplying || isRestoring}
              className="h-8 px-3 rounded-[8px] bg-white/[0.04] hover:bg-white/[0.08] disabled:opacity-35 border border-white/[0.07] text-xs font-medium text-zinc-300 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 text-zinc-400" />
              <span>重置参数</span>
            </button>
            <button
              type="button"
              onClick={handleRestoreClick}
              disabled={!hasOriginalBackup || isApplying || isRestoring}
              data-tooltip={hasOriginalBackup ? '恢复到未编辑前的原始图片' : '当前已是原始图片'}
              data-tooltip-side="top"
              className="h-8 px-3 rounded-[8px] bg-white/[0.04] hover:bg-white/[0.08] disabled:opacity-35 border border-white/[0.07] text-xs font-medium text-zinc-300 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              {isRestoring ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#7AA2FF]" />
              ) : (
                <History className="w-3.5 h-3.5 text-zinc-400" />
              )}
              <span>还原原图</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isApplying || isRestoring}
              className="h-8 px-3.5 rounded-[8px] hover:bg-white/[0.08] text-xs font-medium text-zinc-300 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleConfirmApply}
              disabled={!loadedImg || isApplying || isRestoring}
              className="h-8 px-4 rounded-[8px] bg-[#5E8BFF] hover:bg-[#7098FF] disabled:opacity-45 text-white text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              {isApplying ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>正在应用...</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>应用编辑</span>
                </>
              )}
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
};
