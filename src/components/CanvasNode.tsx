import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlignLeft,
  ChevronsDownUp,
  ChevronsUpDown,
  CopyPlus,
  Frame,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Loader2,
  Pause,
  Play,
  Plus,
  Video as VideoIcon,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  MULTI_MEDIA_WING_PEEK,
  canNodeAcceptIncomingConnection,
  captureVideoFrame,
  getAnnotationColorPreset,
  getDimensionsForMediaSize,
  getTagColorStyle,
  probeVideoDimensions,
  resolveNodeMediaSource,
} from '../data/presets';
import {
  CanvasNode,
  CanvasTag,
  ImageFilterOption,
  ResizeDirection,
} from '../types/canvas';
import { saveMediaBlob } from '../utils/mediaStore';

export interface ContainerChildSummary {
  total: number;
  image: number;
  video: number;
  text: number;
  annotation: number;
  container: number;
}

interface CanvasNodeProps {
  node: CanvasNode;
  isSelected: boolean;
  isMultiSelected: boolean;
  isResizing?: boolean;
  isDropTarget?: boolean;
  isConnectionTarget: boolean;
  isConnectionSource?: boolean;
  isVideoPlaying?: boolean;
  isGroupExpanded?: boolean;
  viewportScale: number;
  childSummary?: ContainerChildSummary;
  tagCatalog: CanvasTag[];
  onNodePointerDown: (id: string, e: React.PointerEvent) => void;
  onStartContainerResize?: (
    nodeId: string,
    direction: ResizeDirection,
    e: React.PointerEvent
  ) => void;
  onStartConnection: (
    nodeId: string,
    clientX: number,
    clientY: number,
    direction?: 'outgoing' | 'incoming'
  ) => void;
  onQuickDragMenu: (nodeId: string, clientX: number, clientY: number) => void;
  onQuickInputMenu?: (nodeId: string, clientX: number, clientY: number) => void;
  onUpdateNode: (
    id: string,
    updater: (node: CanvasNode) => CanvasNode,
    options?: { recordHistory?: boolean; historyLabel?: string }
  ) => void;
  onSelectImageGroupIndex?: (nodeId: string, nextIndex: number) => void;
  onSelectVideoGroupIndex?: (nodeId: string, nextIndex: number) => void;
  onToggleImageGroupExpand?: (nodeId: string, expanded: boolean) => void;
  onSplitImageGroupItem?: (nodeId: string, itemIndex: number) => void;
  onUnpackImageGroup?: (nodeId: string) => void;
  onSplitVideoGroupItem?: (nodeId: string, itemIndex: number) => void;
  onUnpackVideoGroup?: (nodeId: string) => void;
  onInlineEditStart?: () => void;
  onInlineEditCommit?: (didChange: boolean, label: string) => void;
  onToggleCollapse?: (id: string) => void;
  onToggleVideoPlay?: (id: string) => void;
  onOpenTextEditor: (id: string) => void;
  onFocusNode: (id: string) => void;
}

const FILTER_CSS: Record<ImageFilterOption, string> = {
  none: 'none',
  mono: 'grayscale(100%) contrast(1.08)',
  warm: 'sepia(24%) saturate(1.18) brightness(1.03)',
  cinema: 'contrast(1.15) saturate(0.88) brightness(0.96)',
  vivid: 'saturate(1.35) contrast(1.08)',
};

const SIMULATED_VIDEO_DURATION = 8;

function formatVideoTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const STANDARD_ASPECT_RATIOS: Array<{ label: string; value: number }> = [
  { label: '1:1', value: 1 },
  { label: '16:9', value: 16 / 9 },
  { label: '9:16', value: 9 / 16 },
  { label: '4:3', value: 4 / 3 },
  { label: '3:4', value: 3 / 4 },
];

function getNearestAspectLabel(width: number, height: number): string {
  const ratio = width / Math.max(1, height);
  let best = STANDARD_ASPECT_RATIOS[0];
  let bestDiff = Math.abs(Math.log(ratio / best.value));
  for (let i = 1; i < STANDARD_ASPECT_RATIOS.length; i += 1) {
    const candidate = STANDARD_ASPECT_RATIOS[i];
    const diff = Math.abs(Math.log(ratio / candidate.value));
    if (diff < bestDiff) {
      best = candidate;
      bestDiff = diff;
    }
  }
  return best.label;
}

export const CanvasNodeComponent: React.FC<CanvasNodeProps> = ({
  node,
  isSelected,
  isMultiSelected,
  isResizing = false,
  isDropTarget = false,
  isConnectionTarget,
  isConnectionSource = false,
  isVideoPlaying = false,
  isGroupExpanded = false,
  viewportScale,
  childSummary,
  tagCatalog,
  onNodePointerDown,
  onStartContainerResize,
  onStartConnection,
  onQuickDragMenu,
  onQuickInputMenu,
  onUpdateNode,
  onSelectImageGroupIndex,
  onSelectVideoGroupIndex,
  onToggleImageGroupExpand,
  onSplitImageGroupItem,
  onUnpackImageGroup,
  onSplitVideoGroupItem,
  onUnpackVideoGroup,
  onInlineEditStart,
  onInlineEditCommit,
  onToggleCollapse,
  onToggleVideoPlay,
  onOpenTextEditor,
  onFocusNode,
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const [isRenamingTitle, setIsRenamingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(node.title);

  // Annotation inline edit state
  const [isEditingInline, setIsEditingInline] = useState(false);
  const inlineTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const inlineInitialTextRef = useRef<string>('');
  const inlinePointerDownRef = useRef<{ x: number; y: number } | null>(null);

  // Video local playback state
  const prefersReducedMotion = useReducedMotion();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const progressFillRef = useRef<HTMLDivElement | null>(null);
  const progressThumbTrackRef = useRef<HTMLDivElement | null>(null);
  const simVideoImgRef = useRef<HTMLImageElement | null>(null);
  const simProgressRef = useRef(0);
  const lastDisplayedSecRef = useRef(-1);
  const [isMuted, setIsMuted] = useState(true);
  const [simProgress, setSimProgress] = useState(0);
  const [videoCurrentTime, setVideoCurrentTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [isScrubbing, setIsScrubbing] = useState(false);

  const applyProgressVisuals = useCallback(
    (percent: number, updateSimImage: boolean) => {
      const clamped = Math.max(0, Math.min(100, percent));
      if (progressFillRef.current) {
        progressFillRef.current.style.transform = `scaleX(${clamped / 100})`;
      }
      if (progressThumbTrackRef.current) {
        progressThumbTrackRef.current.style.transform = `translate3d(${clamped}%, 0, 0)`;
      }
      if (progressBarRef.current) {
        progressBarRef.current.setAttribute('aria-valuenow', String(Math.round(clamped)));
      }
      if (updateSimImage && simVideoImgRef.current) {
        if (prefersReducedMotion) {
          simVideoImgRef.current.style.transform = 'scale(1)';
        } else if (clamped > 0 || isVideoPlaying) {
          const scale = 1.02 + (clamped / 100) * 0.14;
          const tx = ((clamped - 50) / 50) * 10;
          simVideoImgRef.current.style.transform = `scale(${scale}) translate3d(${tx}px, 0, 0)`;
        } else {
          simVideoImgRef.current.style.transform = 'scale(1.02)';
        }
      }
    },
    [isVideoPlaying, prefersReducedMotion]
  );

  // Multi-media group wheel damping, symmetric wing hover & video fan-out hover preview state
  const wheelAccumRef = useRef(0);
  const wheelLastStepAtRef = useRef(0);
  const [hoveredWing, setHoveredWing] = useState<'prev' | 'next' | null>(null);
  const [flipDirection, setFlipDirection] = useState<-1 | 0 | 1>(0);
  const [hoveredFanVideoIdx, setHoveredFanVideoIdx] = useState<number | null>(null);
  const [fanHoverProgress, setFanHoverProgress] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isRenamingTitle) {
      setTitleDraft(node.title);
    }
  }, [node.title, isRenamingTitle]);

  const activeVideoGroupKey =
    node.type === 'video' && node.data.videoGroup && node.data.videoGroup.length > 1
      ? node.data.videoGroup[
          Math.max(0, Math.min(node.data.videoGroup.length - 1, node.data.activeVideoIndex ?? 0))
        ]?.id ?? String(node.data.activeVideoIndex ?? 0)
      : node.data.videoUrl ?? '';

  // Reset playback position to 00:00 when video source or active group clip changes,
  // while preserving current play/pause state
  useEffect(() => {
    simProgressRef.current = 0;
    lastDisplayedSecRef.current = -1;
    applyProgressVisuals(0, Boolean(node.data.isSimulatedVideo));
    setVideoCurrentTime(0);
    setSimProgress(0);
    if (node.data.videoUrl) {
      setVideoDuration(0);
      const vid = videoRef.current;
      if (vid) {
        try {
          vid.currentTime = 0;
        } catch {
          // ignore if metadata not yet loaded
        }
        if (isVideoPlaying) {
          vid.play().catch(() => {});
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.data.videoUrl, activeVideoGroupKey]);

  // Hover live motion preview ticker for expanded video fan-out cards
  useEffect(() => {
    if (!isGroupExpanded || hoveredFanVideoIdx === null) {
      setFanHoverProgress(0);
      return;
    }
    setFanHoverProgress(0);
    const timer = window.setInterval(() => {
      setFanHoverProgress((p) => (p >= 100 ? 0 : p + 1.35));
    }, 60);
    return () => window.clearInterval(timer);
  }, [isGroupExpanded, hoveredFanVideoIdx]);

  // Sync native <video> element with lifted playback state
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (isVideoPlaying && vid.paused) {
      vid.play().catch(() => {});
    } else if (!isVideoPlaying && !vid.paused) {
      vid.pause();
    }
  }, [isVideoPlaying, node.data.videoUrl, activeVideoGroupKey]);

  // Smooth 60fps+ GPU-composited progress tracking for native uploaded <video>
  useEffect(() => {
    if (!node.data.videoUrl || !isVideoPlaying || isScrubbing) return;
    let rafId = 0;
    const syncFrame = () => {
      const vid = videoRef.current;
      if (vid) {
        const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
        if (dur > 0) {
          setVideoDuration((prev) => (prev === dur ? prev : dur));
          applyProgressVisuals((vid.currentTime / dur) * 100, false);
        }
        const wholeSec = Math.floor(vid.currentTime);
        if (wholeSec !== lastDisplayedSecRef.current) {
          lastDisplayedSecRef.current = wholeSec;
          setVideoCurrentTime(vid.currentTime);
        }
      }
      rafId = window.requestAnimationFrame(syncFrame);
    };
    rafId = window.requestAnimationFrame(syncFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
      const vid = videoRef.current;
      if (vid) {
        setVideoCurrentTime(vid.currentTime);
      }
    };
  }, [node.data.videoUrl, isVideoPlaying, isScrubbing, applyProgressVisuals]);

  // Smooth 60fps+ requestAnimationFrame playback ticker synced to SIMULATED_VIDEO_DURATION
  useEffect(() => {
    if (!node.data.isSimulatedVideo || !isVideoPlaying || isScrubbing) return;
    const durationMs = SIMULATED_VIDEO_DURATION * 1000;
    let lastTs = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - lastTs));
      lastTs = now;
      let next = simProgressRef.current + (dt / durationMs) * 100;
      if (next >= 100) next = next % 100;
      simProgressRef.current = next;
      applyProgressVisuals(next, true);
      const wholeSec = Math.floor((next / 100) * SIMULATED_VIDEO_DURATION);
      if (wholeSec !== lastDisplayedSecRef.current) {
        lastDisplayedSecRef.current = wholeSec;
        setSimProgress(next);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      setSimProgress(simProgressRef.current);
    };
  }, [node.data.isSimulatedVideo, isVideoPlaying, isScrubbing, applyProgressVisuals]);

  const handleProgressPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();

    const seekFromClientX = (clientX: number, forceSyncState = false) => {
      const track = progressBarRef.current;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const percent = ratio * 100;

      if (node.data.videoUrl) {
        const vid = videoRef.current;
        const dur =
          vid && Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : videoDuration;
        if (dur > 0) {
          const nextTime = ratio * dur;
          if (vid) {
            vid.currentTime = nextTime;
          }
          applyProgressVisuals(percent, false);
          const wholeSec = Math.floor(nextTime);
          if (forceSyncState || wholeSec !== lastDisplayedSecRef.current) {
            lastDisplayedSecRef.current = wholeSec;
            setVideoCurrentTime(nextTime);
          }
        }
      } else {
        simProgressRef.current = percent;
        applyProgressVisuals(percent, true);
        const wholeSec = Math.floor((percent / 100) * SIMULATED_VIDEO_DURATION);
        if (forceSyncState || wholeSec !== lastDisplayedSecRef.current) {
          lastDisplayedSecRef.current = wholeSec;
          setSimProgress(percent);
        }
      }
    };

    setIsScrubbing(true);
    seekFromClientX(e.clientX, true);

    const handleMove = (moveEvt: PointerEvent) => {
      seekFromClientX(moveEvt.clientX, false);
    };

    const handleUp = (upEvt: PointerEvent) => {
      seekFromClientX(upEvt.clientX, true);
      setIsScrubbing(false);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const handleDragPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button, input, textarea, [data-no-drag="true"]')) return;

    e.stopPropagation();
    onNodePointerDown(node.id, e);
  };

  const handleOutputHandlePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;

    const checkMove = (moveEvt: PointerEvent) => {
      const dist = Math.hypot(moveEvt.clientX - startX, moveEvt.clientY - startY);
      if (dist > 5 && !moved) {
        moved = true;
        window.removeEventListener('pointermove', checkMove);
        window.removeEventListener('pointerup', checkUp);
        onStartConnection(node.id, moveEvt.clientX, moveEvt.clientY, 'outgoing');
      }
    };

    const checkUp = (upEvt: PointerEvent) => {
      window.removeEventListener('pointermove', checkMove);
      window.removeEventListener('pointerup', checkUp);
      if (!moved) {
        onQuickDragMenu(node.id, upEvt.clientX, upEvt.clientY);
      }
    };

    window.addEventListener('pointermove', checkMove);
    window.addEventListener('pointerup', checkUp);
  };

  const handleInputHandlePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;

    const checkMove = (moveEvt: PointerEvent) => {
      const dist = Math.hypot(moveEvt.clientX - startX, moveEvt.clientY - startY);
      if (dist > 5 && !moved) {
        moved = true;
        window.removeEventListener('pointermove', checkMove);
        window.removeEventListener('pointerup', checkUp);
        onStartConnection(node.id, moveEvt.clientX, moveEvt.clientY, 'incoming');
      }
    };

    const checkUp = (upEvt: PointerEvent) => {
      window.removeEventListener('pointermove', checkMove);
      window.removeEventListener('pointerup', checkUp);
      if (!moved) {
        onQuickInputMenu?.(node.id, upEvt.clientX, upEvt.clientY);
      }
    };

    window.addEventListener('pointermove', checkMove);
    window.addEventListener('pointerup', checkUp);
  };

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

  const tagColorMap = new Map(tagCatalog.map((t) => [t.name, t.color]));
  const nodeTags = node.data.tags ?? [];

  const hasImage =
    node.type === 'image' && (Boolean(node.data.imageUrl) || Boolean(node.data.imageAssetId));
  const hasVideo =
    node.type === 'video' &&
    (Boolean(node.data.videoUrl) ||
      Boolean(node.data.videoAssetId) ||
      Boolean(node.data.isSimulatedVideo));

  const imageGroup =
    node.type === 'image' && node.data.imageGroup && node.data.imageGroup.length > 1
      ? node.data.imageGroup
      : null;
  const videoGroup =
    node.type === 'video' && node.data.videoGroup && node.data.videoGroup.length > 1
      ? node.data.videoGroup
      : null;

  const isMultiImageGroup = Boolean(imageGroup && hasImage && node.status !== 'generating');
  const isMultiVideoGroup = Boolean(videoGroup && hasVideo && node.status !== 'generating');
  const isMultiMediaGroup = isMultiImageGroup || isMultiVideoGroup;
  const activeGroupLength = imageGroup?.length ?? videoGroup?.length ?? 0;

  const activeImageIndex = imageGroup
    ? Math.max(0, Math.min(imageGroup.length - 1, node.data.activeImageIndex ?? 0))
    : 0;
  const activeVideoIndex = videoGroup
    ? Math.max(0, Math.min(videoGroup.length - 1, node.data.activeVideoIndex ?? 0))
    : 0;

  const prevImageIndex = imageGroup
    ? (activeImageIndex - 1 + imageGroup.length) % imageGroup.length
    : 0;
  const nextImageIndex = imageGroup
    ? (activeImageIndex + 1) % imageGroup.length
    : 0;
  const prevVideoIndex = videoGroup
    ? (activeVideoIndex - 1 + videoGroup.length) % videoGroup.length
    : 0;
  const nextVideoIndex = videoGroup
    ? (activeVideoIndex + 1) % videoGroup.length
    : 0;

  const prevImageItem = imageGroup ? imageGroup[prevImageIndex] : null;
  const nextImageItem = imageGroup ? imageGroup[nextImageIndex] : null;
  const prevVideoItem = videoGroup ? videoGroup[prevVideoIndex] : null;
  const nextVideoItem = videoGroup ? videoGroup[nextVideoIndex] : null;

  const showExpandedImageFanOut = Boolean(isMultiImageGroup && isGroupExpanded);
  const showExpandedVideoFanOut = Boolean(isMultiVideoGroup && isGroupExpanded);
  const showExpandedFanOut = showExpandedImageFanOut || showExpandedVideoFanOut;

  const stepMediaGroup = (dir: -1 | 1) => {
    setFlipDirection(dir);
    if (isMultiImageGroup && onSelectImageGroupIndex) {
      onSelectImageGroupIndex(node.id, activeImageIndex + dir);
    } else if (isMultiVideoGroup && onSelectVideoGroupIndex) {
      onSelectVideoGroupIndex(node.id, activeVideoIndex + dir);
    }
  };

  const handleMediaGroupWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!isMultiMediaGroup || !isSelected || showExpandedFanOut) {
      return;
    }
    if (e.ctrlKey || e.metaKey) return;
    e.stopPropagation();

    const primaryDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (Math.abs(primaryDelta) < 1) return;

    if (wheelAccumRef.current !== 0 && Math.sign(wheelAccumRef.current) !== Math.sign(primaryDelta)) {
      wheelAccumRef.current = 0;
    }
    wheelAccumRef.current += primaryDelta;

    const now = performance.now();
    const STEP_THRESHOLD = 45;
    const COOLDOWN_MS = 110;
    if (Math.abs(wheelAccumRef.current) >= STEP_THRESHOLD && now - wheelLastStepAtRef.current >= COOLDOWN_MS) {
      const dir: -1 | 1 = wheelAccumRef.current > 0 ? 1 : -1;
      wheelAccumRef.current = 0;
      wheelLastStepAtRef.current = now;
      stepMediaGroup(dir);
    }
  };
  const mediaSource = resolveNodeMediaSource(node);
  const isUploadedMedia = mediaSource === 'uploaded';
  const acceptsIncomingConnection = canNodeAcceptIncomingConnection(node);
  const edits = node.data.imageEdits ?? { filter: 'none', rotation: 0, flipH: false, flipV: false };

  const safeScale = Math.max(0.05, viewportScale);
  const uiScaleComp = Math.max(0.85, Math.min(1.2, 1 / Math.sqrt(safeScale)));

  const TypeIcon =
    node.type === 'container'
      ? Frame
      : node.type === 'image'
      ? ImageIcon
      : node.type === 'video'
      ? VideoIcon
      : AlignLeft;

  const isContainer = node.type === 'container';
  const isAnnotation = node.type === 'annotation';
  const isCollapsedContainer = isContainer && Boolean(node.data.collapsed);
  const annotationPreset = isAnnotation ? getAnnotationColorPreset(node.data.noteColor) : null;
  const annotationFontSize = node.data.annotationFontSize ?? 'md';
  const annotationFontClass =
    annotationFontSize === 'sm'
      ? 'text-[13px] leading-[1.55] font-medium'
      : annotationFontSize === 'lg'
      ? 'text-[18px] leading-[1.5] font-bold'
      : 'text-[15px] leading-[1.6] font-semibold';

  const enterInlineEdit = () => {
    if (!isAnnotation || isEditingInline) return;
    inlineInitialTextRef.current = node.data.textContent ?? '';
    onInlineEditStart?.();
    setIsEditingInline(true);
    requestAnimationFrame(() => {
      const ta = inlineTextareaRef.current;
      if (ta) {
        ta.focus();
        const len = ta.value.length;
        ta.setSelectionRange(len, len);
      }
    });
  };

  const exitInlineEdit = () => {
    if (!isEditingInline) return;
    setIsEditingInline(false);
    const currentText = node.data.textContent ?? '';
    const didChange = currentText !== inlineInitialTextRef.current;
    onInlineEditCommit?.(didChange, '编辑注释');
  };

  const commitTitleRename = () => {
    const cleaned = titleDraft.trim();
    if (cleaned && cleaned !== node.title) {
      onUpdateNode(
        node.id,
        (prev) => ({ ...prev, title: cleaned }),
        { historyLabel: isContainer ? '重命名分组' : '重命名节点' }
      );
    } else {
      setTitleDraft(node.title);
    }
    setIsRenamingTitle(false);
  };

  const textBg =
    node.type === 'text'
      ? node.data.noteColor && node.data.noteColor !== '#232326'
        ? node.data.noteColor
        : '#151519'
      : '#151519';

  return (
    <motion.div
      data-node-id={node.id}
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
      style={{
        left: node.x,
        top: node.y,
        width: node.width,
        height: node.height,
        zIndex: showExpandedFanOut ? 45 : isContainer ? 1 : isSelected ? 25 : 10,
      }}
      onPointerDown={handleDragPointerDown}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => {
        setIsHovered(false);
        setHoveredWing(null);
      }}
      className="absolute group select-none"
    >
      {/* Hidden File Picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept={node.type === 'image' ? 'image/*' : node.type === 'video' ? 'video/*' : '*/*'}
        className="hidden"
        onChange={handleFileUpload}
      />

      {/* Top-Left External Node Header (Image / Video / Text) with Inline Double-Click Rename */}
      {!isContainer && !isAnnotation && !showExpandedFanOut && (
        <div className="absolute -top-7 left-0.5 right-0 flex items-center justify-between gap-2 text-zinc-400 hover:text-zinc-200 transition-colors">
          <div className="flex items-center gap-1.5 min-w-0 cursor-grab active:cursor-grabbing">
            <TypeIcon
              className={`w-3.5 h-3.5 shrink-0 transition-colors ${
                isSelected ? 'text-[#84A8FF]' : 'text-zinc-500 group-hover:text-zinc-300'
              }`}
            />
            {isRenamingTitle ? (
              <input
                data-no-drag="true"
                autoFocus
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={commitTitleRename}
                onPointerDown={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitTitleRename();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setTitleDraft(node.title);
                    setIsRenamingTitle(false);
                  }
                }}
                className="w-36 px-1.5 py-0.5 text-[12.5px] font-medium bg-[#121216] border border-[#5E8BFF] rounded-[6px] text-zinc-100 outline-none"
              />
            ) : (
              <span
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setTitleDraft(node.title);
                  setIsRenamingTitle(true);
                }}
                data-tooltip="双击重命名节点"
                data-tooltip-side="top"
                className={`text-[12.5px] font-medium tracking-tight whitespace-nowrap truncate cursor-text transition-colors ${
                  isSelected ? 'text-zinc-100' : 'text-zinc-400 group-hover:text-zinc-200'
                }`}
              >
                {node.title}
              </span>
            )}

            {nodeTags.length > 0 && !isRenamingTitle && (
              <div className="flex items-center gap-1.5 ml-0.5 overflow-hidden">
                {nodeTags.map((tagName) => {
                  const cStyle = getTagColorStyle(tagColorMap.get(tagName));
                  return (
                    <span
                      key={tagName}
                      className="inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap"
                      style={{ color: cStyle.textHex }}
                    >
                      <span className="text-zinc-600" aria-hidden="true">
                        ·
                      </span>
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: cStyle.hex }}
                      />
                      <span>{tagName}</span>
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          {/* Subtle aspect/size metadata on hover or selection (unboxed typography) */}
          {(isHovered || isSelected) && node.type !== 'text' && (
            <span className="text-[10.5px] font-mono-tabular text-zinc-500 whitespace-nowrap shrink-0">
              {hasImage || hasVideo
                ? getNearestAspectLabel(node.width, node.height)
                : node.data.aspectRatio || '1:1'}
            </span>
          )}
        </div>
      )}

      {/* Left Input Connection Port (constant screen size; ~56×56 hit zone; supports click/drag to add or connect upstream nodes and file uploads) */}
      {acceptsIncomingConnection && !showExpandedFanOut && (
        <div
          role="button"
          tabIndex={0}
          aria-label="拖出连线引用上游或单击添加上游节点"
          data-handle="input"
          data-node-id={node.id}
          data-no-drag="true"
          onPointerDown={handleInputHandlePointerDown}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              onQuickInputMenu?.(node.id, rect.left, rect.top + rect.height / 2);
            }
          }}
          style={{
            right: `calc(100% + ${isMultiMediaGroup ? MULTI_MEDIA_WING_PEEK : 0}px)`,
            top: '50%',
            transform: `translateY(-50%) scale(${1 / safeScale})`,
            transformOrigin: 'right center',
          }}
          className="absolute z-20 w-[56px] h-[56px] pr-[12px] outline-none flex items-center justify-end pointer-events-auto cursor-crosshair group/input-port"
        >
          <span
            data-tooltip="拖出连线引用上游，或单击添加上游节点"
            data-tooltip-side="left"
            style={{
              transform: `scale(${isConnectionTarget ? 1.2 : 1})`,
            }}
            className={`w-6 h-6 rounded-[7px] flex items-center justify-center border transition-[opacity,background-color,border-color,color,box-shadow,transform] duration-150 group-focus-visible/input-port:ring-2 group-focus-visible/input-port:ring-[#5E8BFF] ${
              isConnectionTarget
                ? 'opacity-100 bg-[#5E8BFF]/25 border-[#7AA2FF] text-[#B3CAFF] shadow-[0_0_16px_rgba(94,139,255,0.55)]'
                : isHovered || (isSelected && !isMultiSelected)
                ? 'opacity-100 bg-[#141418]/92 border-white/18 text-zinc-300 group-hover/input-port:bg-[#5E8BFF]/20 group-hover/input-port:border-[#5E8BFF] group-hover/input-port:text-[#A6C1FF]'
                : 'opacity-0 group-hover/input-port:opacity-100 group-hover/input-port:bg-[#5E8BFF]/20 group-hover/input-port:border-[#5E8BFF] group-hover/input-port:text-[#A6C1FF]'
            }`}
          >
            <Plus className="w-3 h-3" />
          </span>
        </div>
      )}

      {/* Right Output Connection Port (constant screen size regardless of canvas zoom; ~56×56 invisible hit zone bridges edge gap and triggers on click/drag without selecting the node) */}
      {!isContainer && !isAnnotation && !showExpandedFanOut && (
        <button
          type="button"
          data-handle="output"
          data-node-id={node.id}
          data-no-drag="true"
          onPointerDown={handleOutputHandlePointerDown}
          aria-label="拖出连线或新建下游节点"
          style={{
            left: `calc(100% + ${isMultiMediaGroup ? MULTI_MEDIA_WING_PEEK : 0}px)`,
            top: '50%',
            transform: `translateY(-50%) scale(${1 / safeScale})`,
            transformOrigin: 'left center',
          }}
          className="absolute z-20 w-[56px] h-[56px] pl-[12px] p-0 bg-transparent border-0 outline-none flex items-center justify-start pointer-events-auto cursor-crosshair group/output-port"
        >
          <span
            data-tooltip="拖出连线引用此节点，或单击新建下游"
            data-tooltip-side="right"
            style={{
              transform: `scale(${isConnectionSource ? 1.2 : 1})`,
            }}
            className={`w-6 h-6 rounded-[7px] flex items-center justify-center border transition-[opacity,background-color,border-color,color,box-shadow,transform] duration-150 group-focus-visible/output-port:ring-2 group-focus-visible/output-port:ring-[#5E8BFF] ${
              isConnectionSource
                ? 'opacity-100 bg-[#5E8BFF]/25 border-[#7AA2FF] text-[#B3CAFF] shadow-[0_0_16px_rgba(94,139,255,0.55)]'
                : isHovered || (isSelected && !isMultiSelected)
                ? 'opacity-100 bg-[#141418]/92 border-white/18 text-zinc-300 group-hover/output-port:bg-[#5E8BFF]/20 group-hover/output-port:border-[#5E8BFF] group-hover/output-port:text-[#A6C1FF]'
                : 'opacity-0 group-hover/output-port:opacity-100 group-hover/output-port:bg-[#5E8BFF]/20 group-hover/output-port:border-[#5E8BFF] group-hover/output-port:text-[#A6C1FF]'
            }`}
          >
            <Plus className="w-3 h-3" />
          </span>
        </button>
      )}

      {/* Symmetric Side-Peeking Collection Wings (Collapsed State for Multi-Image & Multi-Video Groups) */}
      {isMultiMediaGroup && !showExpandedFanOut && activeGroupLength > 1 && (() => {
        const wingWidth = Math.min(Math.round(node.width * 0.56), 184);
        const wingRestingOffset = MULTI_MEDIA_WING_PEEK;
        const leftShift =
          hoveredWing === 'prev' ? -10 : isHovered || isSelected ? -6 : 0;
        const rightShift =
          hoveredWing === 'next' ? 10 : isHovered || isSelected ? 6 : 0;

        const prevUrl = isMultiImageGroup
          ? prevImageItem?.imageUrl
          : prevVideoItem?.videoPosterUrl;
        const nextUrl = isMultiImageGroup
          ? nextImageItem?.imageUrl
          : nextVideoItem?.videoPosterUrl;
        const prevEdits = prevImageItem?.imageEdits ?? {
          filter: 'none' as ImageFilterOption,
          rotation: 0,
          flipH: false,
          flipV: false,
        };
        const nextEdits = nextImageItem?.imageEdits ?? {
          filter: 'none' as ImageFilterOption,
          rotation: 0,
          flipH: false,
          flipV: false,
        };
        const prevIndexDisplay = (isMultiImageGroup ? prevImageIndex : prevVideoIndex) + 1;
        const nextIndexDisplay = (isMultiImageGroup ? nextImageIndex : nextVideoIndex) + 1;
        const unitLabel = isMultiImageGroup ? '张' : '个视频';

        return (
          <>
            {/* Left Peeking Wing (Previous Item, Circular) */}
            <button
              type="button"
              data-no-drag="true"
              data-tooltip={`上一${unitLabel} (${prevIndexDisplay}/${activeGroupLength})`}
              data-tooltip-side="left"
              aria-label={`切换到上一${unitLabel}`}
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onMouseEnter={() => setHoveredWing('prev')}
              onMouseLeave={() => setHoveredWing((w) => (w === 'prev' ? null : w))}
              onClick={(e) => {
                e.stopPropagation();
                stepMediaGroup(-1);
              }}
              style={{
                left: -wingRestingOffset,
                width: wingWidth,
                transform: `translate3d(${leftShift}px, 0, 0)`,
              }}
              className={`absolute top-[8%] bottom-[8%] z-[1] rounded-[13px] overflow-hidden bg-[#14141B] cursor-pointer transition-[transform,border-color,box-shadow] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E8BFF] ${
                hoveredWing === 'prev'
                  ? 'border border-[#7AA2FF]/80 shadow-[0_14px_30px_rgba(0,0,0,0.78),0_0_16px_rgba(94,139,255,0.22)]'
                  : isSelected
                  ? 'border border-[#5E8BFF]/42 shadow-[0_12px_28px_rgba(0,0,0,0.72)]'
                  : 'border border-white/[0.18] shadow-[0_12px_26px_rgba(0,0,0,0.68)]'
              }`}
            >
              {prevUrl ? (
                <img
                  src={prevUrl}
                  alt={`上一${unitLabel}`}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  style={
                    isMultiImageGroup
                      ? {
                          filter: `${FILTER_CSS[prevEdits.filter] === 'none' ? '' : `${FILTER_CSS[prevEdits.filter]} `}brightness(${
                            hoveredWing === 'prev' ? 0.86 : 0.62
                          })`.trim(),
                          transform: `scale(${prevEdits.flipH ? -1 : 1}, ${prevEdits.flipV ? -1 : 1}) rotate(${prevEdits.rotation}deg)`,
                        }
                      : {
                          filter: `brightness(${hoveredWing === 'prev' ? 0.86 : 0.62})`,
                        }
                  }
                  className="w-full h-full object-cover transition-[filter] duration-150"
                />
              ) : (
                <div className="w-full h-full bg-[#171720] flex items-center justify-start pl-2 text-zinc-500">
                  {isMultiImageGroup ? (
                    <ImageIcon className="w-3.5 h-3.5" />
                  ) : (
                    <VideoIcon className="w-3.5 h-3.5" />
                  )}
                </div>
              )}
              {/* Depth Scrim Toward Center Card Seam */}
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-r from-black/15 via-black/35 to-black/75 pointer-events-none"
              />
              {/* Subtle Edge Highlight Rim */}
              <div
                aria-hidden="true"
                className="absolute inset-y-0 left-0 w-px bg-white/20 pointer-events-none"
              />
            </button>

            {/* Right Peeking Wing (Next Item, Circular) */}
            <button
              type="button"
              data-no-drag="true"
              data-tooltip={`下一${unitLabel} (${nextIndexDisplay}/${activeGroupLength})`}
              data-tooltip-side="right"
              aria-label={`切换到下一${unitLabel}`}
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onMouseEnter={() => setHoveredWing('next')}
              onMouseLeave={() => setHoveredWing((w) => (w === 'next' ? null : w))}
              onClick={(e) => {
                e.stopPropagation();
                stepMediaGroup(1);
              }}
              style={{
                right: -wingRestingOffset,
                width: wingWidth,
                transform: `translate3d(${rightShift}px, 0, 0)`,
              }}
              className={`absolute top-[8%] bottom-[8%] z-[1] rounded-[13px] overflow-hidden bg-[#14141B] cursor-pointer transition-[transform,border-color,box-shadow] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E8BFF] ${
                hoveredWing === 'next'
                  ? 'border border-[#7AA2FF]/80 shadow-[0_14px_30px_rgba(0,0,0,0.78),0_0_16px_rgba(94,139,255,0.22)]'
                  : isSelected
                  ? 'border border-[#5E8BFF]/42 shadow-[0_12px_28px_rgba(0,0,0,0.72)]'
                  : 'border border-white/[0.18] shadow-[0_12px_26px_rgba(0,0,0,0.68)]'
              }`}
            >
              {nextUrl ? (
                <img
                  src={nextUrl}
                  alt={`下一${unitLabel}`}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  style={
                    isMultiImageGroup
                      ? {
                          filter: `${FILTER_CSS[nextEdits.filter] === 'none' ? '' : `${FILTER_CSS[nextEdits.filter]} `}brightness(${
                            hoveredWing === 'next' ? 0.86 : 0.62
                          })`.trim(),
                          transform: `scale(${nextEdits.flipH ? -1 : 1}, ${nextEdits.flipV ? -1 : 1}) rotate(${nextEdits.rotation}deg)`,
                        }
                      : {
                          filter: `brightness(${hoveredWing === 'next' ? 0.86 : 0.62})`,
                        }
                  }
                  className="w-full h-full object-cover transition-[filter] duration-150"
                />
              ) : (
                <div className="w-full h-full bg-[#171720] flex items-center justify-end pr-2 text-zinc-500">
                  {isMultiImageGroup ? (
                    <ImageIcon className="w-3.5 h-3.5" />
                  ) : (
                    <VideoIcon className="w-3.5 h-3.5" />
                  )}
                </div>
              )}
              {/* Depth Scrim Toward Center Card Seam */}
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-l from-black/15 via-black/35 to-black/75 pointer-events-none"
              />
              {/* Subtle Edge Highlight Rim */}
              <div
                aria-hidden="true"
                className="absolute inset-y-0 right-0 w-px bg-white/20 pointer-events-none"
              />
            </button>
          </>
        );
      })()}

      {/* Centered In-Place Horizontal Canvas Fan-Out Strip (Expanded Multi-Image or Multi-Video State) */}
      {showExpandedImageFanOut && imageGroup ? (() => {
        const fanGap = 14;
        const fanPad = 14;
        const stripWidth =
          imageGroup.length * node.width + (imageGroup.length - 1) * fanGap + fanPad * 2;
        const offsetLeft = -Math.round((stripWidth - node.width) / 2);

        return (
          <motion.div
            data-no-drag="true"
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.17, ease: [0.16, 1, 0.3, 1] }}
            style={{
              width: stripWidth,
              left: offsetLeft,
            }}
            className="relative -top-[54px] rounded-[20px] bg-[#0D0D12]/96 backdrop-blur-xl border border-[#5E8BFF]/35 shadow-[0_28px_72px_rgba(0,0,0,0.86),0_0_0_1px_rgba(94,139,255,0.18)] p-[14px]"
          >
            {/* Fan-Out Header Bar */}
            <div className="h-7 mb-3 px-0.5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 min-w-0">
                <Layers className="w-3.5 h-3.5 text-[#84A8FF] shrink-0" />
                <span className="text-[12.5px] font-medium text-zinc-100 truncate">
                  {node.title}
                </span>
                <span className="text-zinc-600" aria-hidden="true">
                  ·
                </span>
                <span className="text-[11.5px] text-zinc-300 font-mono-tabular whitespace-nowrap">
                  {activeImageIndex + 1} / {imageGroup.length}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {onUnpackImageGroup && (
                  <button
                    type="button"
                    data-tooltip="原地拆分为多个独立图片节点"
                    data-tooltip-side="top"
                    onClick={(e) => {
                      e.stopPropagation();
                      onUnpackImageGroup(node.id);
                    }}
                    className="h-7 px-2.5 rounded-[8px] bg-white/[0.06] hover:bg-[#5E8BFF]/20 border border-white/[0.1] hover:border-[#5E8BFF]/45 text-[11.5px] font-medium text-zinc-200 hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <LayoutGrid className="w-3.5 h-3.5 text-[#84A8FF]" />
                    <span>全部拆分</span>
                  </button>
                )}
                <button
                  type="button"
                  data-tooltip="收起图片集合 (Esc)"
                  data-tooltip-side="top"
                  aria-label="收起图片集合"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleImageGroupExpand?.(node.id, false);
                  }}
                  className="h-7 px-2.5 rounded-[8px] bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] text-[11.5px] font-medium text-zinc-300 hover:text-white flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>收起</span>
                </button>
              </div>
            </div>

            {/* Symmetrically Fanned-Out Horizontal Row of Image Cards */}
            <div className="flex items-start gap-[14px]">
              {imageGroup.map((item, idx) => {
                const isItemActive = idx === activeImageIndex;
                const itemEdits = item.imageEdits ?? {
                  filter: 'none' as ImageFilterOption,
                  rotation: 0,
                  flipH: false,
                  flipV: false,
                };
                const indexLabel = String(idx + 1).padStart(2, '0');
                return (
                  <motion.div
                    key={item.id}
                    initial={{ opacity: 0.35, x: (activeImageIndex - idx) * 28, scale: 0.96 }}
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    transition={{
                      duration: 0.18,
                      delay: Math.abs(idx - activeImageIndex) * 0.025,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    style={{ width: node.width }}
                    className="group/fancard shrink-0 flex flex-col gap-2"
                  >
                    <div
                      style={{ width: node.width, height: node.height }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectImageGroupIndex?.(node.id, idx);
                        onToggleImageGroupExpand?.(node.id, false);
                      }}
                      className={`relative rounded-[14px] overflow-hidden bg-[#121216] cursor-pointer transition-[border-color,box-shadow,transform] duration-150 hover:-translate-y-0.5 ${
                        isItemActive
                          ? 'border-[1.5px] border-[#5E8BFF] shadow-[0_0_0_1px_rgba(94,139,255,0.42),0_14px_34px_rgba(0,0,0,0.72)]'
                          : 'border border-white/[0.12] hover:border-white/[0.34] shadow-[0_12px_28px_rgba(0,0,0,0.62)]'
                      }`}
                    >
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.label || `${node.title} ${indexLabel}`}
                          referrerPolicy="no-referrer"
                          draggable={false}
                          style={{
                            filter: FILTER_CSS[itemEdits.filter],
                            transform: `scale(${itemEdits.flipH ? -1 : 1}, ${itemEdits.flipV ? -1 : 1}) rotate(${itemEdits.rotation}deg)`,
                          }}
                          className="w-full h-full object-cover transition-transform duration-200"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-zinc-600">
                          <ImageIcon className="w-6 h-6" />
                        </div>
                      )}

                      {/* Top-Right Hover Quick Actions: Single-Card Split */}
                      <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5 opacity-0 group-hover/fancard:opacity-100 transition-opacity duration-150">
                        {onSplitImageGroupItem && (
                          <button
                            type="button"
                            data-no-drag="true"
                            data-tooltip="拆出为独立图片节点"
                            data-tooltip-side="top"
                            aria-label={`将第 ${idx + 1} 张拆出为独立节点`}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onSplitImageGroupItem(node.id, idx);
                            }}
                            className="h-7 px-2 rounded-[7px] bg-[#0B0B0E]/82 backdrop-blur-md border border-white/15 text-zinc-100 text-[11px] font-medium flex items-center gap-1 hover:bg-[#191922] hover:border-[#5E8BFF]/60 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <CopyPlus className="w-3 h-3 text-[#84A8FF]" />
                            <span>拆出</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Clean Unboxed Metadata Footer Below Card */}
                    <div className="px-1 flex items-center justify-between gap-2 text-[11.5px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`font-mono-tabular font-medium ${
                            isItemActive ? 'text-[#8FB0FF]' : 'text-zinc-400'
                          }`}
                        >
                          {indexLabel}
                        </span>
                        <span className="text-zinc-600" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-zinc-300 truncate">
                          {item.label || `方案 ${indexLabel}`}
                        </span>
                      </div>
                      <span
                        className={`text-[11px] whitespace-nowrap shrink-0 transition-colors ${
                          isItemActive
                            ? 'text-[#8FB0FF] font-medium'
                            : 'text-zinc-500 group-hover/fancard:text-zinc-200'
                        }`}
                      >
                        {isItemActive ? '当前主图' : '设为主图'}
                      </span>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </motion.div>
        );
      })() : showExpandedVideoFanOut && videoGroup ? (() => {
        const fanGap = 14;
        const fanPad = 14;
        const stripWidth =
          videoGroup.length * node.width + (videoGroup.length - 1) * fanGap + fanPad * 2;
        const offsetLeft = -Math.round((stripWidth - node.width) / 2);

        return (
          <motion.div
            data-no-drag="true"
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.17, ease: [0.16, 1, 0.3, 1] }}
            style={{
              width: stripWidth,
              left: offsetLeft,
            }}
            className="relative -top-[54px] rounded-[20px] bg-[#0D0D12]/96 backdrop-blur-xl border border-[#5E8BFF]/35 shadow-[0_28px_72px_rgba(0,0,0,0.86),0_0_0_1px_rgba(94,139,255,0.18)] p-[14px]"
          >
            {/* Video Fan-Out Header Bar */}
            <div className="h-7 mb-3 px-0.5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 min-w-0">
                <Layers className="w-3.5 h-3.5 text-[#84A8FF] shrink-0" />
                <span className="text-[12.5px] font-medium text-zinc-100 truncate">
                  {node.title}
                </span>
                <span className="text-zinc-600" aria-hidden="true">
                  ·
                </span>
                <span className="text-[11.5px] text-zinc-300 font-mono-tabular whitespace-nowrap">
                  {activeVideoIndex + 1} / {videoGroup.length}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {onUnpackVideoGroup && (
                  <button
                    type="button"
                    data-tooltip="原地拆分为多个独立视频节点"
                    data-tooltip-side="top"
                    onClick={(e) => {
                      e.stopPropagation();
                      setHoveredFanVideoIdx(null);
                      onUnpackVideoGroup(node.id);
                    }}
                    className="h-7 px-2.5 rounded-[8px] bg-white/[0.06] hover:bg-[#5E8BFF]/20 border border-white/[0.1] hover:border-[#5E8BFF]/45 text-[11.5px] font-medium text-zinc-200 hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <LayoutGrid className="w-3.5 h-3.5 text-[#84A8FF]" />
                    <span>全部拆分</span>
                  </button>
                )}
                <button
                  type="button"
                  data-tooltip="收起视频集合 (Esc)"
                  data-tooltip-side="top"
                  aria-label="收起视频集合"
                  onClick={(e) => {
                    e.stopPropagation();
                    setHoveredFanVideoIdx(null);
                    onToggleImageGroupExpand?.(node.id, false);
                  }}
                  className="h-7 px-2.5 rounded-[8px] bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] text-[11.5px] font-medium text-zinc-300 hover:text-white flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>收起</span>
                </button>
              </div>
            </div>

            {/* Symmetrically Fanned-Out Horizontal Row of Video Cards (Hover to Preview) */}
            <div className="flex items-start gap-[14px]">
              {videoGroup.map((item, idx) => {
                const isItemActive = idx === activeVideoIndex;
                const isCardHovered = hoveredFanVideoIdx === idx;
                const indexLabel = String(idx + 1).padStart(2, '0');
                return (
                  <motion.div
                    key={item.id}
                    initial={{ opacity: 0.35, x: (activeVideoIndex - idx) * 28, scale: 0.96 }}
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    transition={{
                      duration: 0.18,
                      delay: Math.abs(idx - activeVideoIndex) * 0.025,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    style={{ width: node.width }}
                    className="group/fancard shrink-0 flex flex-col gap-2"
                  >
                    <div
                      style={{ width: node.width, height: node.height }}
                      onMouseEnter={() => setHoveredFanVideoIdx(idx)}
                      onMouseLeave={() =>
                        setHoveredFanVideoIdx((prev) => (prev === idx ? null : prev))
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        setHoveredFanVideoIdx(null);
                        onSelectVideoGroupIndex?.(node.id, idx);
                        onToggleImageGroupExpand?.(node.id, false);
                      }}
                      className={`relative rounded-[14px] overflow-hidden bg-black cursor-pointer transition-[border-color,box-shadow,transform] duration-150 hover:-translate-y-0.5 ${
                        isItemActive
                          ? 'border-[1.5px] border-[#5E8BFF] shadow-[0_0_0_1px_rgba(94,139,255,0.42),0_14px_34px_rgba(0,0,0,0.72)]'
                          : 'border border-white/[0.12] hover:border-white/[0.34] shadow-[0_12px_28px_rgba(0,0,0,0.62)]'
                      }`}
                    >
                      {item.videoUrl ? (
                        <video
                          src={item.videoUrl}
                          poster={item.videoPosterUrl}
                          muted
                          loop
                          playsInline
                          preload="metadata"
                          ref={(el) => {
                            if (!el) return;
                            if (isCardHovered) {
                              if (el.paused) {
                                el.currentTime = 0;
                                el.play().catch(() => {});
                              }
                            } else if (!el.paused) {
                              el.pause();
                              try {
                                el.currentTime = 0;
                              } catch {
                                // ignore
                              }
                            }
                          }}
                          className="w-full h-full object-cover"
                        />
                      ) : item.videoPosterUrl ? (
                        <div className="relative w-full h-full overflow-hidden">
                          <img
                            src={item.videoPosterUrl}
                            alt={item.label || `${node.title} ${indexLabel}`}
                            referrerPolicy="no-referrer"
                            draggable={false}
                            style={{
                              transform: isCardHovered
                                ? `scale(${1.02 + (fanHoverProgress / 100) * 0.14}) translateX(${
                                    ((fanHoverProgress - 50) / 50) * 10
                                  }px)`
                                : 'scale(1.02)',
                            }}
                            className="w-full h-full object-cover transition-transform duration-150 ease-linear"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/20 pointer-events-none" />
                        </div>
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-zinc-600">
                          <VideoIcon className="w-6 h-6" />
                        </div>
                      )}

                      {/* Top-Right Hover Quick Actions: Single-Card Split */}
                      <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5 opacity-0 group-hover/fancard:opacity-100 transition-opacity duration-150">
                        {onSplitVideoGroupItem && (
                          <button
                            type="button"
                            data-no-drag="true"
                            data-tooltip="拆出为独立视频节点"
                            data-tooltip-side="top"
                            aria-label={`将第 ${idx + 1} 个视频拆出为独立节点`}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onSplitVideoGroupItem(node.id, idx);
                            }}
                            className="h-7 px-2 rounded-[7px] bg-[#0B0B0E]/82 backdrop-blur-md border border-white/15 text-zinc-100 text-[11px] font-medium flex items-center gap-1 hover:bg-[#191922] hover:border-[#5E8BFF]/60 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <CopyPlus className="w-3 h-3 text-[#84A8FF]" />
                            <span>拆出</span>
                          </button>
                        )}
                      </div>

                      {/* Center Subtle Play Cue when resting */}
                      {!isCardHovered && (
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                          <div className="w-9 h-9 rounded-full bg-black/55 backdrop-blur-sm border border-white/15 text-white/90 flex items-center justify-center">
                            <Play className="w-3.5 h-3.5 fill-current translate-x-[1px]" />
                          </div>
                        </div>
                      )}

                      {/* Live Hover Motion Progress Bar at Frame Bottom */}
                      {isCardHovered && !item.videoUrl && (
                        <div className="absolute inset-x-3 bottom-2.5 z-10 h-[3px] rounded-full bg-white/20 overflow-hidden pointer-events-none">
                          <div
                            className="h-full bg-[#7AA2FF] transition-[width] duration-75 ease-linear"
                            style={{ width: `${fanHoverProgress}%` }}
                          />
                        </div>
                      )}
                    </div>

                    {/* Clean Unboxed Metadata Footer Below Card */}
                    <div className="px-1 flex items-center justify-between gap-2 text-[11.5px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`font-mono-tabular font-medium ${
                            isItemActive ? 'text-[#8FB0FF]' : 'text-zinc-400'
                          }`}
                        >
                          {indexLabel}
                        </span>
                        <span className="text-zinc-600" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-zinc-300 truncate">
                          {item.label || `镜头 ${indexLabel}`}
                        </span>
                      </div>
                      <span
                        className={`text-[11px] whitespace-nowrap shrink-0 transition-colors ${
                          isItemActive
                            ? 'text-[#8FB0FF] font-medium'
                            : 'text-zinc-500 group-hover/fancard:text-zinc-200'
                        }`}
                      >
                        {isItemActive ? '当前主视频' : '设为主视频'}
                      </span>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </motion.div>
        );
      })() : (
        /* Main Node Card Surface */
        <div
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (isContainer) {
            if (isCollapsedContainer) {
              onToggleCollapse?.(node.id);
            }
            return;
          }
          if (isAnnotation) {
            enterInlineEdit();
            return;
          }
          if (node.type === 'text') {
            onOpenTextEditor(node.id);
          } else if (hasImage || hasVideo) {
            onFocusNode(node.id);
          } else {
            fileInputRef.current?.click();
          }
        }}
        style={{
          backgroundColor: isContainer
            ? isCollapsedContainer
              ? '#16161B'
              : isDropTarget
              ? 'rgba(94, 139, 255, 0.08)'
              : 'rgba(16, 16, 20, 0.52)'
            : isAnnotation && annotationPreset
            ? annotationPreset.hex
            : textBg,
          borderColor:
            isAnnotation && annotationPreset && !isSelected && !isDropTarget && !isConnectionTarget
              ? annotationPreset.borderHex
              : undefined,
        }}
        className={`relative z-[5] w-full h-full overflow-hidden transition-[border-color,box-shadow] duration-150 ${
          isContainer && !isCollapsedContainer
            ? 'rounded-[16px] backdrop-blur-[2px]'
            : isAnnotation
            ? 'rounded-[14px]'
            : 'rounded-[14px]'
        } ${
          isDropTarget
            ? 'border border-[#5E8BFF] shadow-[0_0_0_1px_rgba(94,139,255,0.45),0_0_30px_rgba(94,139,255,0.22)]'
            : isSelected
            ? 'border border-[#5E8BFF] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_0_0_1px_rgba(94,139,255,0.42),0_18px_40px_-8px_rgba(0,0,0,0.82)]'
            : isConnectionTarget
            ? 'border border-[#7AA2FF] shadow-[0_0_24px_rgba(94,139,255,0.34)]'
            : isContainer && !isCollapsedContainer
            ? 'border border-dashed border-white/[0.14] hover:border-white/[0.24] shadow-[0_12px_32px_rgba(0,0,0,0.4)]'
            : isAnnotation
            ? 'border-[1.5px] shadow-[0_14px_34px_rgba(0,0,0,0.52)]'
            : isMultiMediaGroup
            ? 'border border-white/[0.18] hover:border-white/[0.28] shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_18px_44px_-6px_rgba(0,0,0,0.88)]'
            : 'border border-white/[0.09] hover:border-white/[0.19] shadow-[inset_0_1px_0_rgba(255,255,255,0.055),0_14px_36px_-8px_rgba(0,0,0,0.68)]'
        }`}
      >
        {/* Generating Architectural Skeleton Overlay */}
        {node.status === 'generating' && (
          <div className="absolute inset-0 z-20 bg-[#121216]/96 flex flex-col items-center justify-center gap-3 overflow-hidden">
            <div className="absolute inset-0 bg-gradient-to-r from-transparent via-[#5E8BFF]/[0.09] to-transparent animate-skeleton-sweep" />
            <div className="relative w-9 h-9 rounded-[10px] bg-[#1A1A22] border border-[#5E8BFF]/35 flex items-center justify-center">
              <div className="w-4 h-4 rounded-full border-[1.75px] border-[#5E8BFF]/25 border-t-[#7AA2FF] animate-spin" />
            </div>
            <div className="flex flex-col items-center gap-0.5">
              <span className="text-xs text-zinc-200 font-medium tracking-tight">
                正在生成内容
              </span>
              <span className="text-[10.5px] text-zinc-500 font-mono-tabular">
                {node.data.model || 'Rendering'}
              </span>
            </div>
          </div>
        )}

        {/* IMAGE NODE BODY */}
        {node.type === 'image' && (
          <>
            {hasImage ? (
              <div
                data-wheel-switch={isMultiImageGroup && isSelected && !showExpandedFanOut ? 'true' : undefined}
                onWheel={handleMediaGroupWheel}
                className="relative w-full h-full bg-[#0E0E11]"
              >
                {node.data.imageUrl && (
                  <motion.div
                    key={imageGroup ? imageGroup[activeImageIndex]?.id ?? activeImageIndex : 'single'}
                    initial={
                      flipDirection !== 0
                        ? { opacity: 0.72, x: flipDirection * 14 }
                        : false
                    }
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    className="w-full h-full"
                  >
                    <img
                      src={node.data.imageUrl}
                      alt={node.title}
                      referrerPolicy="no-referrer"
                      draggable={false}
                      style={{
                        filter: FILTER_CSS[edits.filter],
                        transform: `scale(${edits.flipH ? -1 : 1}, ${edits.flipV ? -1 : 1}) rotate(${edits.rotation}deg)`,
                      }}
                      className="w-full h-full object-cover transition-transform duration-200"
                    />
                  </motion.div>
                )}
              </div>
            ) : (
              <div className="relative w-full h-full flex flex-col items-center justify-center gap-2.5 text-zinc-600 p-6">
                {/* Subtle architectural corner reticles */}
                <span className="absolute top-3 left-3 w-2.5 h-2.5 border-t border-l border-white/[0.12]" />
                <span className="absolute top-3 right-3 w-2.5 h-2.5 border-t border-r border-white/[0.12]" />
                <span className="absolute bottom-3 left-3 w-2.5 h-2.5 border-b border-l border-white/[0.12]" />
                <span className="absolute bottom-3 right-3 w-2.5 h-2.5 border-b border-r border-white/[0.12]" />

                <div className="w-11 h-11 rounded-[10px] bg-white/[0.03] border border-white/[0.07] flex items-center justify-center text-zinc-500 group-hover:text-zinc-300 group-hover:border-white/[0.14] transition-colors">
                  <ImageIcon className="w-5 h-5 stroke-[1.5]" />
                </div>
                <span className="text-[11.5px] text-zinc-500 group-hover:text-zinc-400 transition-colors">
                  双击上传或选中生成图像
                </span>
              </div>
            )}
          </>
        )}

        {/* VIDEO NODE BODY */}
        {node.type === 'video' && (() => {
          const isNativeVideo = Boolean(node.data.videoUrl || node.data.videoAssetId);
          const displayCurrentSeconds = isNativeVideo
            ? videoCurrentTime
            : (simProgress / 100) * SIMULATED_VIDEO_DURATION;
          const displayDurationSeconds = isNativeVideo
            ? videoDuration
            : SIMULATED_VIDEO_DURATION;
          const videoProgressPercent = isNativeVideo
            ? videoDuration > 0
              ? Math.max(0, Math.min(100, (videoCurrentTime / videoDuration) * 100))
              : 0
            : Math.max(0, Math.min(100, simProgress));

          return (
            <>
              {hasVideo ? (
                <div
                  data-wheel-switch={isMultiVideoGroup && isSelected && !showExpandedFanOut ? 'true' : undefined}
                  onWheel={handleMediaGroupWheel}
                  className="relative w-full h-full bg-black"
                >
                  {node.data.videoUrl ? (
                    <video
                      ref={videoRef}
                      src={node.data.videoUrl}
                      poster={node.data.videoPosterUrl}
                      muted={isMuted}
                      loop
                      playsInline
                      preload="auto"
                      onLoadedMetadata={(e) => {
                        const v = e.currentTarget;
                        if (Number.isFinite(v.duration) && v.duration > 0) {
                          setVideoDuration(v.duration);
                        }
                        setVideoCurrentTime(v.currentTime || 0);
                        if (
                          v.videoWidth > 0 &&
                          v.videoHeight > 0 &&
                          (node.data.naturalWidth !== v.videoWidth ||
                            node.data.naturalHeight !== v.videoHeight)
                        ) {
                          const dims = getDimensionsForMediaSize(v.videoWidth, v.videoHeight);
                          onUpdateNode(
                            node.id,
                            (prev) => ({
                              ...prev,
                              x: Math.round(prev.x + (prev.width - dims.width) / 2),
                              y: Math.round(prev.y + (prev.height - dims.height) / 2),
                              width: dims.width,
                              height: dims.height,
                              data: {
                                ...prev.data,
                                naturalWidth: v.videoWidth,
                                naturalHeight: v.videoHeight,
                                aspectRatio: dims.aspectRatio,
                              },
                            }),
                            { recordHistory: false }
                          );
                        }
                      }}
                      onLoadedData={(e) => {
                        if (!node.data.videoPosterUrl) {
                          const frameUrl = captureVideoFrame(e.currentTarget);
                          if (frameUrl) {
                            onUpdateNode(
                              node.id,
                              (prev) => ({
                                ...prev,
                                data: {
                                  ...prev.data,
                                  videoPosterUrl: frameUrl,
                                },
                              }),
                              { recordHistory: false }
                            );
                          }
                        }
                      }}
                      onDurationChange={(e) => {
                        const v = e.currentTarget;
                        if (Number.isFinite(v.duration) && v.duration > 0) {
                          setVideoDuration(v.duration);
                        }
                      }}
                      onTimeUpdate={(e) => {
                        if (!isScrubbing && !isVideoPlaying) {
                          const t = e.currentTarget.currentTime;
                          const wholeSec = Math.floor(t);
                          if (wholeSec !== lastDisplayedSecRef.current) {
                            lastDisplayedSecRef.current = wholeSec;
                            setVideoCurrentTime(t);
                          }
                        }
                      }}
                      onSeeked={(e) => {
                        const t = e.currentTarget.currentTime;
                        lastDisplayedSecRef.current = Math.floor(t);
                        setVideoCurrentTime(t);
                        const dur =
                          Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0
                            ? e.currentTarget.duration
                            : videoDuration;
                        if (dur > 0) {
                          applyProgressVisuals((t / dur) * 100, false);
                        }
                      }}
                      className="w-full h-full object-cover"
                    />
                  ) : node.data.videoAssetId ? (
                    node.data.videoPosterUrl ? (
                      <img
                        src={node.data.videoPosterUrl}
                        alt={node.data.videoTitle || node.title}
                        draggable={false}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-[#0E0E11]" />
                    )
                  ) : (
                    <motion.div
                      key={activeVideoGroupKey || 'single-video'}
                      initial={
                        isMultiVideoGroup && flipDirection !== 0
                          ? { opacity: 0.72, x: flipDirection * 14 }
                          : false
                      }
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                      className="relative w-full h-full overflow-hidden"
                    >
                      <img
                        ref={simVideoImgRef}
                        src={node.data.videoPosterUrl}
                        alt={node.data.videoTitle || 'Video Preview'}
                        referrerPolicy="no-referrer"
                        draggable={false}
                        style={{
                          transform: prefersReducedMotion
                            ? 'scale(1)'
                            : isVideoPlaying || simProgress > 0
                              ? `scale(${1.02 + (simProgress / 100) * 0.14}) translate3d(${
                                  ((simProgress - 50) / 50) * 10
                                }px, 0, 0)`
                              : 'scale(1.02)',
                        }}
                        className="w-full h-full object-cover will-change-transform"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/25 pointer-events-none" />
                    </motion.div>
                  )}

                  {/* Top-Left Timecode Readout */}
                  <div className="absolute top-2.5 left-2.5 z-10 px-2 py-0.5 rounded-[6px] bg-black/68 backdrop-blur-md border border-white/[0.12] text-[10.5px] text-zinc-200 font-mono-tabular pointer-events-none flex items-center gap-1.5">
                    <span>
                      {formatVideoTime(displayCurrentSeconds)} / {formatVideoTime(displayDurationSeconds)}
                    </span>
                  </div>

                  {/* Bottom playback controls */}
                  <div
                    data-no-drag="true"
                    onPointerDown={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    className="absolute inset-x-0 bottom-0 z-10 p-2.5 bg-gradient-to-t from-black/85 to-transparent flex items-center gap-2.5"
                  >
                    <button
                      type="button"
                      aria-label={isVideoPlaying ? '暂停视频' : '播放视频'}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleVideoPlay?.(node.id);
                      }}
                      className="w-7 h-7 rounded-[7px] bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors shrink-0"
                    >
                      {isVideoPlaying ? (
                        <Pause className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5 translate-x-[0.5px]" />
                      )}
                    </button>

                    {/* Interactive Scrubber Track */}
                    <div
                      ref={progressBarRef}
                      role="slider"
                      aria-label="视频播放进度"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(videoProgressPercent)}
                      data-no-drag="true"
                      onPointerDown={handleProgressPointerDown}
                      onClick={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => e.stopPropagation()}
                      className="group/scrubber relative flex-1 py-2.5 flex items-center cursor-pointer select-none touch-none"
                    >
                      <div
                        className={`relative w-full rounded-full bg-white/20 transition-[height] duration-150 ${
                          isScrubbing ? 'h-[5px]' : 'h-1 group-hover/scrubber:h-[5px]'
                        }`}
                      >
                        <div className="absolute inset-0 rounded-full overflow-hidden">
                          <div
                            ref={progressFillRef}
                            className="w-full h-full rounded-full bg-[#7AA2FF] origin-left will-change-transform"
                            style={{ transform: `scaleX(${videoProgressPercent / 100})` }}
                          />
                        </div>
                        <div
                          ref={progressThumbTrackRef}
                          style={{ transform: `translate3d(${videoProgressPercent}%, 0, 0)` }}
                          className="absolute inset-0 pointer-events-none will-change-transform"
                        >
                          <div
                            className={`absolute top-1/2 left-0 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-white border border-[#5E8BFF] shadow-[0_0_8px_rgba(94,139,255,0.7)] transition-opacity duration-150 ${
                              isScrubbing ? 'opacity-100 scale-110' : 'opacity-0 group-hover/scrubber:opacity-100'
                            }`}
                          />
                        </div>
                      </div>
                    </div>

                    {node.data.videoUrl && (
                      <button
                        type="button"
                        data-tooltip={isMuted ? '取消静音' : '静音'}
                        data-tooltip-side="top"
                        aria-label={isMuted ? '取消静音' : '静音'}
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsMuted((m) => !m);
                        }}
                        className="w-7 h-7 rounded-[7px] hover:bg-white/15 text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer transition-colors shrink-0"
                      >
                        {isMuted ? (
                          <VolumeX className="w-3.5 h-3.5" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
              <div className="relative w-full h-full flex flex-col items-center justify-center gap-2.5 text-zinc-600 p-6">
                <span className="absolute top-3 left-3 w-2.5 h-2.5 border-t border-l border-white/[0.12]" />
                <span className="absolute top-3 right-3 w-2.5 h-2.5 border-t border-r border-white/[0.12]" />
                <span className="absolute bottom-3 left-3 w-2.5 h-2.5 border-b border-l border-white/[0.12]" />
                <span className="absolute bottom-3 right-3 w-2.5 h-2.5 border-b border-r border-white/[0.12]" />

                <div className="w-11 h-11 rounded-[10px] bg-white/[0.03] border border-white/[0.07] flex items-center justify-center text-zinc-500 group-hover:text-zinc-300 group-hover:border-white/[0.14] transition-colors">
                  <Play className="w-4 h-4 stroke-[1.8] translate-x-[1px]" />
                </div>
                <span className="text-[11.5px] text-zinc-500 group-hover:text-zinc-400 transition-colors">
                  双击上传或选中生成动态镜头
                </span>
              </div>
              )}
            </>
          );
        })()}

        {/* TEXT NODE BODY */}
        {node.type === 'text' && (
          <div
            data-wheel-scroll={isSelected ? 'true' : undefined}
            onPointerDown={(e) => {
              const el = e.currentTarget;
              if (el.scrollHeight > el.clientHeight) {
                const rect = el.getBoundingClientRect();
                const isOnScrollbar = e.clientX - rect.left >= el.clientWidth * viewportScale;
                if (isOnScrollbar) {
                  e.stopPropagation();
                }
              }
            }}
            className="w-full h-full p-5 flex flex-col overflow-y-auto overscroll-contain"
          >
            {node.data.textContent?.trim() ? (
              <div className="text-[13.5px] text-zinc-100 leading-[1.68] whitespace-pre-wrap break-words pr-1">
                {node.data.textContent}
              </div>
            ) : (
              <div className="h-full flex flex-col justify-between">
                <span className="text-[13px] text-zinc-500 leading-relaxed">
                  双击进入专注富文本写作，或选中后通过下方提示词生成脚本...
                </span>
                <div className="flex items-center gap-2 text-[11px] text-zinc-600 font-mono-tabular">
                  <span>TEXT</span>
                  <span aria-hidden="true">·</span>
                  <span>支持 H1-H3 / 列表</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ANNOTATION / STICKY NOTE BODY */}
        {isAnnotation && annotationPreset && (
          <div className="w-full h-full p-4 flex flex-col">
            {isEditingInline ? (
              <textarea
                ref={inlineTextareaRef}
                data-no-drag="true"
                value={node.data.textContent ?? ''}
                onPointerDown={(e) => e.stopPropagation()}
                onChange={(e) =>
                  onUpdateNode(
                    node.id,
                    (prev) => ({
                      ...prev,
                      data: { ...prev.data, textContent: e.target.value },
                    }),
                    { recordHistory: false }
                  )
                }
                onBlur={exitInlineEdit}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    inlineTextareaRef.current?.blur();
                  }
                }}
                placeholder="输入注释内容..."
                style={{
                  color: annotationPreset.textHex,
                  caretColor: annotationPreset.textHex,
                }}
                className={`w-full h-full resize-none bg-transparent outline-none ${annotationFontClass} ${
                  annotationPreset.isDark
                    ? 'placeholder:text-white/55'
                    : 'placeholder:text-zinc-900/45'
                }`}
              />
            ) : (
              <div
                onPointerDown={(e) => {
                  inlinePointerDownRef.current = { x: e.clientX, y: e.clientY };
                }}
                onClick={(e) => {
                  if (e.shiftKey || e.metaKey || e.ctrlKey) return;
                  const down = inlinePointerDownRef.current;
                  inlinePointerDownRef.current = null;
                  if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) {
                    return;
                  }
                  enterInlineEdit();
                }}
                className="w-full h-full overflow-y-auto pr-0.5 cursor-text"
              >
                {node.data.textContent?.trim() ? (
                  <div
                    style={{ color: annotationPreset.textHex }}
                    className={`${annotationFontClass} whitespace-pre-wrap break-words`}
                  >
                    {node.data.textContent}
                  </div>
                ) : (
                  <div
                    style={{ color: annotationPreset.placeholderHex }}
                    className={`${annotationFontClass} select-none`}
                  >
                    点击输入注释内容...
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* CONTAINER / GROUP NODE BODY */}
        {isContainer && (
          <div className="w-full h-full flex flex-col">
            <div
              className={`h-10 px-3.5 flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing ${
                isCollapsedContainer ? 'pt-1' : 'border-b border-white/[0.07] bg-white/[0.02]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Frame className="w-3.5 h-3.5 text-[#7AA2FF] shrink-0" />
                {isRenamingTitle ? (
                  <input
                    data-no-drag="true"
                    autoFocus
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    onBlur={commitTitleRename}
                    onPointerDown={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitTitleRename();
                      else if (e.key === 'Escape') {
                        setTitleDraft(node.title);
                        setIsRenamingTitle(false);
                      }
                    }}
                    className="w-32 px-1.5 py-0.5 text-xs font-medium bg-black/50 border border-[#5E8BFF] rounded-[6px] text-zinc-100 outline-none"
                  />
                ) : (
                  <span
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setTitleDraft(node.title);
                      setIsRenamingTitle(true);
                    }}
                    data-tooltip="双击重命名分组"
                    data-tooltip-side="top"
                    className="text-[12.5px] font-medium text-zinc-100 tracking-tight truncate cursor-text"
                  >
                    {node.title}
                  </span>
                )}
                {!isCollapsedContainer && (
                  <span className="text-[11px] text-zinc-500 font-mono-tabular whitespace-nowrap shrink-0">
                    · {childSummary?.total ?? 0} 节点
                  </span>
                )}
                {nodeTags.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-hidden">
                    {nodeTags.map((tagName) => {
                      const cStyle = getTagColorStyle(tagColorMap.get(tagName));
                      return (
                        <span
                          key={tagName}
                          className="inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap"
                          style={{ color: cStyle.textHex }}
                        >
                          <span className="text-zinc-600" aria-hidden="true">
                            ·
                          </span>
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: cStyle.hex }}
                          />
                          <span>{tagName}</span>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              <button
                type="button"
                data-no-drag="true"
                data-tooltip={isCollapsedContainer ? '展开分组' : '折叠分组'}
                data-tooltip-side="top"
                aria-label={isCollapsedContainer ? '展开分组' : '折叠分组'}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleCollapse?.(node.id);
                }}
                className="w-7 h-7 rounded-[7px] hover:bg-white/[0.08] text-zinc-400 hover:text-zinc-100 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                {isCollapsedContainer ? (
                  <ChevronsUpDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronsDownUp className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {isCollapsedContainer && (
              <div className="px-3.5 pb-3 pt-1 flex items-center gap-1.5 text-xs text-zinc-400 font-mono-tabular truncate">
                {childSummary && childSummary.total > 0 ? (
                  <>
                    <span className="text-zinc-200">{childSummary.total} 个子节点</span>
                    {childSummary.image > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{childSummary.image} 图片</span>
                      </>
                    )}
                    {childSummary.video > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{childSummary.video} 视频</span>
                      </>
                    )}
                    {childSummary.text > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{childSummary.text} 文本</span>
                      </>
                    )}
                    {childSummary.annotation > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{childSummary.annotation} 注释</span>
                      </>
                    )}
                    {childSummary.container > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{childSummary.container} 子组</span>
                      </>
                    )}
                  </>
                ) : (
                  <span className="text-zinc-500">空分组 · 点击右侧展开</span>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      )}

      {/* Invisible Edge & Corner Resize Hit Zones (Single-Selected Expanded Container & Annotation Nodes) */}
      {((isContainer && !isCollapsedContainer) || isAnnotation) && isSelected && !isMultiSelected && (
        <>
          {(
            [
              {
                dir: 'nw' as ResizeDirection,
                pos: 'left-[2px] top-[2px] -translate-x-1/2 -translate-y-1/2',
                cursor: 'cursor-nwse-resize',
                label: isAnnotation ? '向左上缩放注释' : '向左上缩放分组',
              },
              {
                dir: 'ne' as ResizeDirection,
                pos: 'right-[2px] top-[2px] translate-x-1/2 -translate-y-1/2',
                cursor: 'cursor-nesw-resize',
                label: isAnnotation ? '向右上缩放注释' : '向右上缩放分组',
              },
              {
                dir: 'sw' as ResizeDirection,
                pos: 'left-[2px] bottom-[2px] -translate-x-1/2 translate-y-1/2',
                cursor: 'cursor-nesw-resize',
                label: isAnnotation ? '向左下缩放注释' : '向左下缩放分组',
              },
              {
                dir: 'se' as ResizeDirection,
                pos: 'right-[2px] bottom-[2px] translate-x-1/2 translate-y-1/2',
                cursor: 'cursor-nwse-resize',
                label: isAnnotation ? '向右下缩放注释' : '向右下缩放分组',
              },
            ] as const
          ).map((handle) => (
            <div
              key={handle.dir}
              role="presentation"
              aria-label={handle.label}
              data-no-drag="true"
              data-resize-handle={handle.dir}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                onStartContainerResize?.(node.id, handle.dir, e);
              }}
              className={`absolute ${handle.pos} z-30 w-6 h-6 ${handle.cursor}`}
            />
          ))}

          {(
            [
              {
                dir: 'n' as ResizeDirection,
                pos: 'left-3 right-3 top-0 -translate-y-1/2 h-3',
                cursor: 'cursor-ns-resize',
                label: isAnnotation ? '向上缩放注释高度' : '向上缩放分组高度',
              },
              {
                dir: 's' as ResizeDirection,
                pos: 'left-3 right-3 bottom-0 translate-y-1/2 h-3',
                cursor: 'cursor-ns-resize',
                label: isAnnotation ? '向下缩放注释高度' : '向下缩放分组高度',
              },
              {
                dir: 'w' as ResizeDirection,
                pos: 'top-3 bottom-3 left-0 -translate-x-1/2 w-3',
                cursor: 'cursor-ew-resize',
                label: isAnnotation ? '向左缩放注释宽度' : '向左缩放分组宽度',
              },
              {
                dir: 'e' as ResizeDirection,
                pos: 'top-3 bottom-3 right-0 translate-x-1/2 w-3',
                cursor: 'cursor-ew-resize',
                label: isAnnotation ? '向右缩放注释宽度' : '向右缩放分组宽度',
              },
            ] as const
          ).map((handle) => (
            <div
              key={handle.dir}
              role="presentation"
              aria-label={handle.label}
              data-no-drag="true"
              data-resize-handle={handle.dir}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                onStartContainerResize?.(node.id, handle.dir, e);
              }}
              className={`absolute ${handle.pos} z-30 ${handle.cursor}`}
            />
          ))}

          {isResizing && (
            <div
              style={{ transform: `scale(${uiScaleComp})`, transformOrigin: 'top right' }}
              className="absolute -bottom-7 right-0 z-30 px-2 py-0.5 rounded-[6px] obsidian-popover border-[#5E8BFF]/45 text-[11px] text-[#B3CAFF] font-mono-tabular pointer-events-none whitespace-nowrap"
            >
              {Math.round(node.width)} × {Math.round(node.height)}
            </div>
          )}
        </>
      )}
    </motion.div>
  );
};
