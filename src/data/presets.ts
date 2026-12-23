import landscapeMistyPavilion from '../assets/images/landscape_misty_pavilion_1794661910600.jpg';
import editorialArchitecturalLight from '../assets/images/editorial_architectural_light_1794661911037.jpg';
import cyberneticBotanicalGlass from '../assets/images/cybernetic_botanical_glass_1794661914494.jpg';
import obsidianCeramicVessel from '../assets/images/obsidian_ceramic_vessel_1796392776245.jpg';
import twilightWaterCourtyard from '../assets/images/twilight_water_courtyard_1796392777804.jpg';
import silkSculptureChiaroscuro from '../assets/images/silk_sculpture_chiaroscuro_1796392778142.jpg';
import {
  AspectRatioOption,
  CanvasEdge,
  CanvasNode,
  CanvasNodeData,
  CanvasTag,
  ImageGroupItem,
  MediaSource,
  NodeType,
  TagColorId,
  VideoGroupItem,
} from '../types/canvas';

/**
 * Resolves whether a node's media was locally uploaded or AI-generated,
 * preserving backward compatibility with legacy saved canvas snapshots.
 */
export function resolveNodeMediaSource(node: CanvasNode): MediaSource | undefined {
  if (node.data.mediaSource) return node.data.mediaSource;
  if (node.type === 'image' && (node.data.imageUrl || node.data.imageAssetId)) {
    if (
      node.data.imageAssetId ||
      node.data.imageUrl?.startsWith('data:') ||
      node.data.imageUrl?.startsWith('blob:')
    ) {
      return 'uploaded';
    }
    return 'generated';
  }
  if (node.type === 'video') {
    if (node.data.videoUrl || node.data.videoAssetId) return 'uploaded';
    if (node.data.isSimulatedVideo || node.data.videoPosterUrl) return 'generated';
  }
  if (node.type === 'text') {
    if (
      node.data.textContent?.trim() ||
      node.data.promptText?.trim() ||
      (node.data.promptTokens?.length ?? 0) > 0
    ) {
      return 'generated';
    }
  }
  return undefined;
}

export const PRESET_IMAGES = [
  {
    id: 'misty-pavilion',
    label: '云雾山水亭阁',
    keywords: ['山水', '中国', '古风', '亭', '云', '水墨', '仙境', 'mountain', 'ink', 'landscape', 'pavilion', 'mist', 'crane'],
    url: landscapeMistyPavilion,
    naturalWidth: 1408,
    naturalHeight: 792,
  },
  {
    id: 'architectural-light',
    label: '光影建筑中庭',
    keywords: ['建筑', '光影', '水泥', '极简', '人像', '空间', 'architecture', 'concrete', 'light', 'shadow', 'minimal'],
    url: editorialArchitecturalLight,
    naturalWidth: 960,
    naturalHeight: 1280,
  },
  {
    id: 'botanical-glass',
    label: '琉璃幽兰雕塑',
    keywords: ['玻璃', '花', '微距', '产品', '雕塑', '暗调', 'glass', 'flower', 'orchid', 'sculpture', 'macro', 'product'],
    url: cyberneticBotanicalGlass,
    naturalWidth: 1024,
    naturalHeight: 1024,
  },
  {
    id: 'obsidian-ceramic',
    label: '黑曜陶皿光影',
    keywords: ['陶', '器皿', '静物', '质感', '黑', '暖金', 'ceramic', 'vessel', 'pottery', 'still life', 'matte', 'obsidian'],
    url: obsidianCeramicVessel,
    naturalWidth: 1024,
    naturalHeight: 1024,
  },
  {
    id: 'twilight-courtyard',
    label: '暮蓝水院亭廊',
    keywords: ['水', '庭院', '暮色', '倒影', '夜景', '廊', 'water', 'courtyard', 'twilight', 'reflection', 'pool', 'pavilion'],
    url: twilightWaterCourtyard,
    naturalWidth: 1408,
    naturalHeight: 792,
  },
  {
    id: 'silk-chiaroscuro',
    label: '浮影丝绸雕塑',
    keywords: ['丝绸', '布料', '抽象', '飘逸', '时尚', '黑白', 'silk', 'fabric', 'fashion', 'abstract', 'drape', 'chiaroscuro'],
    url: silkSculptureChiaroscuro,
    naturalWidth: 960,
    naturalHeight: 1280,
  },
];

/**
 * Syncs top-level active image fields back into the active imageGroup slot
 * (so per-image filters/crops/rotations are preserved when switching images).
 */
export function syncActiveImageIntoGroup(data: CanvasNodeData): CanvasNodeData {
  const group = data.imageGroup;
  if (!group || group.length <= 1) return data;
  const activeIdx = Math.max(0, Math.min(group.length - 1, data.activeImageIndex ?? 0));
  const currentItem = group[activeIdx];
  const updatedItem: ImageGroupItem = {
    ...currentItem,
    imageUrl: data.imageUrl,
    imageAssetId: data.imageAssetId,
    naturalWidth: data.naturalWidth,
    naturalHeight: data.naturalHeight,
    imageEdits: data.imageEdits ?? { filter: 'none', rotation: 0, flipH: false, flipV: false },
    originalImageUrl: data.originalImageUrl,
    originalImageAssetId: data.originalImageAssetId,
    originalNaturalWidth: data.originalNaturalWidth,
    originalNaturalHeight: data.originalNaturalHeight,
  };
  const nextGroup = group.map((item, i) => (i === activeIdx ? updatedItem : item));
  return {
    ...data,
    imageGroup: nextGroup,
    activeImageIndex: activeIdx,
  };
}

/**
 * Switches a multi-image node's active index, persisting edits from the previous
 * active image and projecting the newly selected image onto top-level node fields.
 */
export function applyActiveImageIndex(data: CanvasNodeData, rawNextIndex: number): CanvasNodeData {
  const synced = syncActiveImageIntoGroup(data);
  const group = synced.imageGroup;
  if (!group || group.length <= 1) return synced;
  const len = group.length;
  const nextIndex = ((rawNextIndex % len) + len) % len;
  const target = group[nextIndex];
  return {
    ...synced,
    activeImageIndex: nextIndex,
    imageUrl: target.imageUrl,
    imageAssetId: target.imageAssetId,
    naturalWidth: target.naturalWidth,
    naturalHeight: target.naturalHeight,
    imageEdits: target.imageEdits ?? { filter: 'none', rotation: 0, flipH: false, flipV: false },
    originalImageUrl: target.originalImageUrl,
    originalImageAssetId: target.originalImageAssetId,
    originalNaturalWidth: target.originalNaturalWidth,
    originalNaturalHeight: target.originalNaturalHeight,
  };
}

/**
 * Syncs top-level active video fields back into the active videoGroup slot.
 */
export function syncActiveVideoIntoGroup(data: CanvasNodeData): CanvasNodeData {
  const group = data.videoGroup;
  if (!group || group.length <= 1) return data;
  const activeIdx = Math.max(0, Math.min(group.length - 1, data.activeVideoIndex ?? 0));
  const currentItem = group[activeIdx];
  const updatedItem: VideoGroupItem = {
    ...currentItem,
    videoUrl: data.videoUrl,
    videoAssetId: data.videoAssetId,
    videoPosterUrl: data.videoPosterUrl,
    isSimulatedVideo: data.isSimulatedVideo,
    videoTitle: data.videoTitle,
    videoPromptSummary: data.videoPromptSummary,
    naturalWidth: data.naturalWidth,
    naturalHeight: data.naturalHeight,
  };
  const nextGroup = group.map((item, i) => (i === activeIdx ? updatedItem : item));
  return {
    ...data,
    videoGroup: nextGroup,
    activeVideoIndex: activeIdx,
  };
}

/**
 * Switches a multi-video node's active index and projects the target video onto top-level fields.
 */
export function applyActiveVideoIndex(data: CanvasNodeData, rawNextIndex: number): CanvasNodeData {
  const synced = syncActiveVideoIntoGroup(data);
  const group = synced.videoGroup;
  if (!group || group.length <= 1) return synced;
  const len = group.length;
  const nextIndex = ((rawNextIndex % len) + len) % len;
  const target = group[nextIndex];
  return {
    ...synced,
    activeVideoIndex: nextIndex,
    videoUrl: target.videoUrl,
    videoAssetId: target.videoAssetId,
    videoPosterUrl: target.videoPosterUrl,
    isSimulatedVideo: target.isSimulatedVideo,
    videoTitle: target.videoTitle,
    videoPromptSummary: target.videoPromptSummary,
    naturalWidth: target.naturalWidth,
    naturalHeight: target.naturalHeight,
  };
}

/**
 * Resting horizontal protrusion (in world px) of the symmetric side-peeking
 * cards on collapsed multi-image and multi-video collection nodes.
 */
export const MULTI_MEDIA_WING_PEEK = 22;

export function isMultiMediaCollectionNode(node: CanvasNode): boolean {
  if (node.status === 'generating') return false;
  if (node.type === 'image') {
    const hasImage = Boolean(node.data.imageUrl || node.data.imageAssetId);
    return hasImage && (node.data.imageGroup?.length ?? 0) > 1;
  }
  if (node.type === 'video') {
    const hasVideo = Boolean(
      node.data.videoUrl || node.data.videoAssetId || node.data.isSimulatedVideo
    );
    return hasVideo && (node.data.videoGroup?.length ?? 0) > 1;
  }
  return false;
}

export function getNodeHorizontalWingOffset(node: CanvasNode): number {
  return isMultiMediaCollectionNode(node) ? MULTI_MEDIA_WING_PEEK : 0;
}

export const TAG_COLOR_ORDER: TagColorId[] = [
  'blue',
  'emerald',
  'amber',
  'rose',
  'violet',
  'cyan',
];

export const TAG_COLOR_PALETTE: Record<
  TagColorId,
  {
    id: TagColorId;
    name: string;
    hex: string;
    textHex: string;
    bgRgba: string;
    borderRgba: string;
  }
> = {
  blue: {
    id: 'blue',
    name: '晴蓝',
    hex: '#3B82F6',
    textHex: '#93C5FD',
    bgRgba: 'rgba(59, 130, 246, 0.14)',
    borderRgba: 'rgba(59, 130, 246, 0.35)',
  },
  emerald: {
    id: 'emerald',
    name: '翠绿',
    hex: '#10B981',
    textHex: '#6EE7B7',
    bgRgba: 'rgba(16, 185, 129, 0.14)',
    borderRgba: 'rgba(16, 185, 129, 0.35)',
  },
  amber: {
    id: 'amber',
    name: '琥珀',
    hex: '#F59E0B',
    textHex: '#FCD34D',
    bgRgba: 'rgba(245, 158, 11, 0.14)',
    borderRgba: 'rgba(245, 158, 11, 0.35)',
  },
  rose: {
    id: 'rose',
    name: '绯红',
    hex: '#F43F5E',
    textHex: '#FDA4AF',
    bgRgba: 'rgba(244, 63, 94, 0.14)',
    borderRgba: 'rgba(244, 63, 94, 0.35)',
  },
  violet: {
    id: 'violet',
    name: '紫罗',
    hex: '#8B5CF6',
    textHex: '#C4B5FD',
    bgRgba: 'rgba(139, 92, 246, 0.14)',
    borderRgba: 'rgba(139, 92, 246, 0.35)',
  },
  cyan: {
    id: 'cyan',
    name: '青碧',
    hex: '#06B6D4',
    textHex: '#67E8F9',
    bgRgba: 'rgba(6, 182, 212, 0.14)',
    borderRgba: 'rgba(6, 182, 212, 0.35)',
  },
};

export function getTagColorStyle(color: TagColorId | undefined) {
  return TAG_COLOR_PALETTE[color ?? 'blue'] ?? TAG_COLOR_PALETTE.blue;
}

export const DEFAULT_TAG_CATALOG: CanvasTag[] = [
  { id: 'tag-visual-ref', name: '视觉参考', color: 'blue' },
  { id: 'tag-hero-shot', name: '核心镜头', color: 'amber' },
  { id: 'tag-storyboard', name: '分镜脚本', color: 'emerald' },
];

export const DEFAULT_SHOWCASE_NODES: CanvasNode[] = [];

export const DEFAULT_SHOWCASE_EDGES: CanvasEdge[] = [];

export interface AnnotationColorPreset {
  name: string;
  hex: string;
  borderHex: string;
  textHex: string;
  mutedHex: string;
  placeholderHex: string;
  dividerRgba: string;
  minimapFill: string;
  minimapStroke: string;
  isDark?: boolean;
}

export const ANNOTATION_COLORS: AnnotationColorPreset[] = [
  {
    name: '亮黄',
    hex: '#FEF08A',
    borderHex: '#FACC15',
    textHex: '#18181B',
    mutedHex: '#52525B',
    placeholderHex: 'rgba(24, 24, 27, 0.48)',
    dividerRgba: 'rgba(24, 24, 27, 0.14)',
    minimapFill: 'rgba(250, 204, 21, 0.82)',
    minimapStroke: '#FDE047',
  },
  {
    name: '珊瑚橙',
    hex: '#FED7AA',
    borderHex: '#FB923C',
    textHex: '#18181B',
    mutedHex: '#57534E',
    placeholderHex: 'rgba(24, 24, 27, 0.48)',
    dividerRgba: 'rgba(24, 24, 27, 0.14)',
    minimapFill: 'rgba(251, 146, 60, 0.82)',
    minimapStroke: '#FDBA74',
  },
  {
    name: '薄荷绿',
    hex: '#A7F3D0',
    borderHex: '#34D399',
    textHex: '#09090B',
    mutedHex: '#3F3F46',
    placeholderHex: 'rgba(9, 9, 11, 0.48)',
    dividerRgba: 'rgba(9, 9, 11, 0.14)',
    minimapFill: 'rgba(52, 211, 153, 0.82)',
    minimapStroke: '#6EE7B7',
  },
];

export function getAnnotationColorPreset(hex?: string): AnnotationColorPreset {
  if (!hex) return ANNOTATION_COLORS[0];
  const matched = ANNOTATION_COLORS.find((c) => c.hex.toLowerCase() === hex.toLowerCase());
  if (matched) return matched;

  if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const isDark = luminance <= 0.48;
    return {
      name: '自定义',
      hex,
      borderHex: isDark ? 'rgba(255, 255, 255, 0.28)' : 'rgba(9, 9, 11, 0.24)',
      textHex: isDark ? '#FAFAFA' : '#18181B',
      mutedHex: isDark ? '#D4D4D8' : '#52525B',
      placeholderHex: isDark ? 'rgba(250, 250, 250, 0.55)' : 'rgba(24, 24, 27, 0.48)',
      dividerRgba: isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(24, 24, 27, 0.14)',
      minimapFill: hex,
      minimapStroke: isDark ? 'rgba(255, 255, 255, 0.45)' : 'rgba(9, 9, 11, 0.4)',
      isDark,
    };
  }

  return ANNOTATION_COLORS[0];
}

export const NOTE_COLORS = [
  { name: '黑曜石', hex: '#151519' },
  { name: '深石板', hex: '#171E29' },
  { name: '暖炭褐', hex: '#221C18' },
  { name: '幽墨绿', hex: '#15201B' },
  { name: '深靛蓝', hex: '#1B1926' },
];

export const MODEL_OPTIONS: Record<NodeType, string[]> = {
  text: ['Gemini 3.1 Flash Lite', 'Gemini 4 Hydrogen', 'Claude 3.7 Sonnet'],
  image: ['Seedream 5.0 Lite', 'Nano Banana 2.1', 'Flux Pro Ultra'],
  video: ['Seedance 2.0 Pro', 'Veo 3 Fast', 'Kling 2.0 Master'],
  annotation: [],
  container: [],
};

export const FIXED_NODE_SHORT_EDGE = 280;
export const DEFAULT_TEXT_NODE_SIZE = { width: FIXED_NODE_SHORT_EDGE, height: 300 };

/**
 * Computes canvas node dimensions with a strictly fixed shortest edge (280px)
 * and unbounded proportional long edge matching the input aspect ratio.
 */
export function computeFixedShortEdgeSize(
  rawWidth: number,
  rawHeight: number,
  shortEdge = FIXED_NODE_SHORT_EDGE
): { width: number; height: number } {
  const safeShort = Math.max(1, Math.round(shortEdge));
  const w = Number.isFinite(rawWidth) && rawWidth > 0 ? rawWidth : safeShort;
  const h = Number.isFinite(rawHeight) && rawHeight > 0 ? rawHeight : safeShort;

  if (w >= h) {
    return {
      width: Math.max(safeShort, Math.round((safeShort * w) / h)),
      height: safeShort,
    };
  }
  return {
    width: safeShort,
    height: Math.max(safeShort, Math.round((safeShort * h) / w)),
  };
}

export function getDimensionsForAspectRatio(
  ratio: AspectRatioOption | undefined,
  shortEdge = FIXED_NODE_SHORT_EDGE
): { width: number; height: number } {
  switch (ratio) {
    case '16:9':
      return computeFixedShortEdgeSize(16, 9, shortEdge);
    case '9:16':
      return computeFixedShortEdgeSize(9, 16, shortEdge);
    case '4:3':
      return computeFixedShortEdgeSize(4, 3, shortEdge);
    case '3:4':
      return computeFixedShortEdgeSize(3, 4, shortEdge);
    case '1:1':
    default:
      return { width: shortEdge, height: shortEdge };
  }
}

export function getDimensionsForMediaSize(
  naturalWidth: number,
  naturalHeight: number,
  shortEdge = FIXED_NODE_SHORT_EDGE
): { width: number; height: number; aspectRatio: AspectRatioOption } {
  const w = Math.max(1, naturalWidth);
  const h = Math.max(1, naturalHeight);
  const ratio = w / h;
  const { width, height } = computeFixedShortEdgeSize(w, h, shortEdge);

  const candidates: { id: AspectRatioOption; val: number }[] = [
    { id: '16:9', val: 16 / 9 },
    { id: '9:16', val: 9 / 16 },
    { id: '4:3', val: 4 / 3 },
    { id: '3:4', val: 3 / 4 },
    { id: '1:1', val: 1 },
  ];
  let best = candidates[0];
  let minDiff = Math.abs(ratio - best.val);
  for (const c of candidates) {
    const diff = Math.abs(ratio - c.val);
    if (diff < minDiff) {
      minDiff = diff;
      best = c;
    }
  }

  return { width, height, aspectRatio: best.id };
}

/**
 * Normalizes any existing image, video, or text node so its shortest edge is
 * locked to FIXED_NODE_SHORT_EDGE (280px) while keeping its visual center anchored.
 * Annotation and container nodes are left unchanged.
 */
export function normalizeNodeFixedShortEdge(node: CanvasNode): CanvasNode {
  if (node.type !== 'image' && node.type !== 'video' && node.type !== 'text') {
    return node;
  }

  let nextDims: { width: number; height: number };

  if (node.type === 'text') {
    if (node.width > 0 && node.height > 0) {
      nextDims = computeFixedShortEdgeSize(node.width, node.height);
    } else {
      nextDims = { ...DEFAULT_TEXT_NODE_SIZE };
    }
  } else {
    const mediaSource = resolveNodeMediaSource(node);
    const hasOriginalBackup = Boolean(
      node.data.originalImageUrl || node.data.originalImageAssetId
    );
    const hasMedia =
      node.type === 'image'
        ? Boolean(node.data.imageUrl || node.data.imageAssetId)
        : Boolean(node.data.videoUrl || node.data.videoAssetId || node.data.isSimulatedVideo);
    const hasNaturalDims =
      typeof node.data.naturalWidth === 'number' &&
      node.data.naturalWidth > 0 &&
      typeof node.data.naturalHeight === 'number' &&
      node.data.naturalHeight > 0;

    if (hasMedia && (mediaSource === 'uploaded' || hasOriginalBackup) && hasNaturalDims) {
      nextDims = computeFixedShortEdgeSize(node.data.naturalWidth!, node.data.naturalHeight!);
    } else if (node.data.aspectRatio) {
      nextDims = getDimensionsForAspectRatio(node.data.aspectRatio);
    } else if (node.width > 0 && node.height > 0) {
      nextDims = computeFixedShortEdgeSize(node.width, node.height);
    } else {
      nextDims = getDimensionsForAspectRatio(node.type === 'video' ? '16:9' : '1:1');
    }
  }

  if (nextDims.width === node.width && nextDims.height === node.height) {
    return node;
  }

  return {
    ...node,
    x: Math.round(node.x + (node.width - nextDims.width) / 2),
    y: Math.round(node.y + (node.height - nextDims.height) / 2),
    width: nextDims.width,
    height: nextDims.height,
  };
}

export function captureVideoFrame(video: HTMLVideoElement): string | undefined {
  try {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return undefined;
    const maxEdge = 320;
    const scale = Math.min(1, maxEdge / Math.max(vw, vh));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vw * scale));
    canvas.height = Math.max(1, Math.round(vh * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.78);
  } catch {
    return undefined;
  }
}

export function probeVideoDimensions(
  url: string
): Promise<{ width: number; height: number; posterUrl?: string } | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;

    let settled = false;
    let seekFallbackTimer: number | null = null;
    let probedWidth = 0;
    let probedHeight = 0;

    const finish = (
      result: { width: number; height: number; posterUrl?: string } | null
    ) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      if (seekFallbackTimer !== null) {
        window.clearTimeout(seekFallbackTimer);
      }
      video.onloadedmetadata = null;
      video.onloadeddata = null;
      video.onseeked = null;
      video.onerror = null;
      video.removeAttribute('src');
      video.load();
      resolve(result);
    };

    const captureAndFinish = () => {
      const width = video.videoWidth || probedWidth;
      const height = video.videoHeight || probedHeight;
      if (width > 0 && height > 0) {
        finish({ width, height, posterUrl: captureVideoFrame(video) });
      } else {
        finish(null);
      }
    };

    const timeoutId = window.setTimeout(() => {
      if (probedWidth > 0 && probedHeight > 0) {
        finish({
          width: probedWidth,
          height: probedHeight,
          posterUrl: captureVideoFrame(video),
        });
      } else {
        finish(null);
      }
    }, 4000);

    video.onloadedmetadata = () => {
      probedWidth = video.videoWidth;
      probedHeight = video.videoHeight;
    };

    video.onloadeddata = () => {
      probedWidth = video.videoWidth || probedWidth;
      probedHeight = video.videoHeight || probedHeight;
      if (Number.isFinite(video.duration) && video.duration > 0.15 && video.currentTime === 0) {
        video.onseeked = () => captureAndFinish();
        seekFallbackTimer = window.setTimeout(() => captureAndFinish(), 500);
        try {
          video.currentTime = Math.min(0.05, video.duration * 0.02);
        } catch {
          captureAndFinish();
        }
      } else {
        captureAndFinish();
      }
    };

    video.onerror = () => finish(null);
    video.src = url;
  });
}

export function createNodeDefaults(type: NodeType, indexHint: number): Omit<CanvasNode, 'id' | 'x' | 'y'> {
  if (type === 'image') {
    const dims = getDimensionsForAspectRatio('1:1');
    return {
      type: 'image',
      title: indexHint > 1 ? `图片生成 ${indexHint}` : '图片生成',
      width: dims.width,
      height: dims.height,
      status: 'idle',
      data: {
        model: 'Seedream 5.0 Lite',
        aspectRatio: '1:1',
        resolution: '2K',
        quantity: 1,
        imageEdits: { filter: 'none', rotation: 0, flipH: false },
      },
    };
  }
  if (type === 'video') {
    const dims = getDimensionsForAspectRatio('16:9');
    return {
      type: 'video',
      title: indexHint > 1 ? `视频生成 ${indexHint}` : '视频生成',
      width: dims.width,
      height: dims.height,
      status: 'idle',
      data: {
        model: 'Seedance 2.0 Pro',
        aspectRatio: '16:9',
        resolution: '2K',
        quantity: 1,
      },
    };
  }
  if (type === 'annotation') {
    return {
      type: 'annotation',
      title: indexHint > 1 ? `注释 ${indexHint}` : '注释',
      width: 240,
      height: 180,
      status: 'ready',
      data: {
        textContent: '',
        noteColor: ANNOTATION_COLORS[0].hex,
        annotationFontSize: 'md',
      },
    };
  }
  if (type === 'container') {
    return {
      type: 'container',
      title: indexHint > 1 ? `分组 ${indexHint}` : '分组 1',
      width: 480,
      height: 360,
      status: 'ready',
      data: {
        collapsed: false,
        expandedSize: { width: 480, height: 360 },
      },
    };
  }
  return {
    type: 'text',
    title: indexHint > 1 ? `文本生成 ${indexHint}` : '文本生成',
    width: DEFAULT_TEXT_NODE_SIZE.width,
    height: DEFAULT_TEXT_NODE_SIZE.height,
    status: 'idle',
    data: {
      model: 'Gemini 3.1 Flash Lite',
      quantity: 1,
      noteColor: '#151519',
    },
  };
}

/**
 * Single source of truth for directed reference connection rules.
 * Container & annotation nodes cannot participate in reference edges,
 * and video nodes cannot be used as references for image nodes.
 */
export function canNodesConnect(sourceType: NodeType, targetType: NodeType): boolean {
  if (
    sourceType === 'container' ||
    sourceType === 'annotation' ||
    targetType === 'container' ||
    targetType === 'annotation'
  ) {
    return false;
  }
  if (sourceType === 'video' && targetType === 'image') {
    return false;
  }
  return true;
}

/**
 * Returns true when a node is a locally uploaded image or video asset.
 */
export function isUploadedMediaNode(node: CanvasNode): boolean {
  return (
    (node.type === 'image' || node.type === 'video') &&
    resolveNodeMediaSource(node) === 'uploaded'
  );
}

/**
 * Returns true if the node can receive incoming connections on its left input port.
 * Containers, annotations, and locally uploaded image/video nodes cannot accept inputs.
 */
export function canNodeAcceptIncomingConnection(node: CanvasNode): boolean {
  if (node.type === 'container' || node.type === 'annotation') {
    return false;
  }
  if (isUploadedMediaNode(node)) {
    return false;
  }
  return true;
}

/**
 * Node-aware single source of truth for directed reference connections.
 */
export function canCanvasNodesConnect(source: CanvasNode, target: CanvasNode): boolean {
  if (source.id === target.id) return false;
  if (!canNodesConnect(source.type, target.type)) return false;
  return canNodeAcceptIncomingConnection(target);
}

/**
 * Pure frontend deterministic + prompt-reactive generation simulator.
 * Produces rich local artwork, structured creative copy, or animated motion previews
 * incorporating upstream connected @ reference nodes.
 */
export function simulateNodeGeneration(
  targetNode: CanvasNode,
  promptText: string,
  referencedNodes: CanvasNode[]
): Partial<CanvasNode> {
  const validRefs = referencedNodes.filter((r) => canCanvasNodesConnect(r, targetNode));
  const cleanPrompt = promptText.trim();
  const nextGenCount = (targetNode.data.generationCount ?? 0) + 1;
  const refNames = validRefs.map((r) => r.title).join('、');
  const firstImageRef = validRefs.find((r) => r.type === 'image' && r.data.imageUrl);
  const textRefs = validRefs
    .filter((r) => r.type === 'text' && r.data.textContent?.trim())
    .map((r) => r.data.textContent!.trim());

  if (targetNode.type === 'image') {
    const lower = (cleanPrompt + ' ' + textRefs.join(' ')).toLowerCase();
    let startIdx = -1;
    for (let i = 0; i < PRESET_IMAGES.length; i += 1) {
      if (PRESET_IMAGES[i].keywords.some((kw) => lower.includes(kw))) {
        startIdx = i;
        break;
      }
    }
    if (startIdx === -1) {
      if (firstImageRef?.data.imageUrl) {
        const refIdx = PRESET_IMAGES.findIndex((p) => p.url === firstImageRef.data.imageUrl);
        startIdx = ((refIdx >= 0 ? refIdx : 0) + nextGenCount + cleanPrompt.length) % PRESET_IMAGES.length;
      } else {
        startIdx = (cleanPrompt.length + nextGenCount - 1) % PRESET_IMAGES.length;
      }
    } else if (targetNode.data.imageUrl === PRESET_IMAGES[startIdx].url && nextGenCount > 1) {
      startIdx = (startIdx + 1) % PRESET_IMAGES.length;
    }

    const qty = Math.max(1, Math.min(4, Math.round(targetNode.data.quantity ?? 1)));
    const batchPresets = Array.from({ length: qty }, (_, offset) => {
      return PRESET_IMAGES[(startIdx + offset) % PRESET_IMAGES.length];
    });
    const firstMatched = batchPresets[0];
    const batchStamp = `${Date.now().toString(36)}_${nextGenCount}`;
    const imageGroup: ImageGroupItem[] | undefined =
      qty > 1
        ? batchPresets.map((preset, idx) => ({
            id: `img_${batchStamp}_${idx}`,
            imageUrl: preset.url,
            naturalWidth: preset.naturalWidth,
            naturalHeight: preset.naturalHeight,
            imageEdits: { filter: 'none', rotation: 0, flipH: false, flipV: false },
            label: preset.label,
          }))
        : undefined;

    const chosenRatio = targetNode.data.aspectRatio || '1:1';
    const dims = getDimensionsForAspectRatio(chosenRatio);

    return {
      status: 'ready',
      width: dims.width,
      height: dims.height,
      data: {
        ...targetNode.data,
        mediaSource: 'generated',
        generationCount: nextGenCount,
        imageUrl: firstMatched.url,
        imageAssetId: undefined,
        originalImageUrl: undefined,
        originalImageAssetId: undefined,
        originalNaturalWidth: undefined,
        originalNaturalHeight: undefined,
        naturalWidth: firstMatched.naturalWidth,
        naturalHeight: firstMatched.naturalHeight,
        imageEdits: { filter: 'none', rotation: 0, flipH: false, flipV: false },
        imageGroup,
        activeImageIndex: imageGroup ? 0 : undefined,
      },
    };
  }

  if (targetNode.type === 'video') {
    const lower = (cleanPrompt + ' ' + textRefs.join(' ')).toLowerCase();
    let startIdx = -1;
    for (let i = 0; i < PRESET_IMAGES.length; i += 1) {
      if (PRESET_IMAGES[i].keywords.some((kw) => lower.includes(kw))) {
        startIdx = i;
        break;
      }
    }
    if (startIdx === -1) {
      if (firstImageRef?.data.imageUrl) {
        const refIdx = PRESET_IMAGES.findIndex((p) => p.url === firstImageRef.data.imageUrl);
        startIdx = refIdx >= 0 ? refIdx : (cleanPrompt.length + nextGenCount - 1) % PRESET_IMAGES.length;
      } else {
        startIdx = (cleanPrompt.length + nextGenCount - 1) % PRESET_IMAGES.length;
      }
    } else if (targetNode.data.videoPosterUrl === PRESET_IMAGES[startIdx].url && nextGenCount > 1) {
      startIdx = (startIdx + 1) % PRESET_IMAGES.length;
    }

    const summary = cleanPrompt
      ? cleanPrompt
      : refNames
      ? `基于 ${refNames} 生成的动态运镜镜头`
      : '晨雾山峦推轨运镜 · 24fps 电影级运动插值';

    const qty = Math.max(1, Math.min(4, Math.round(targetNode.data.quantity ?? 1)));
    const batchPosters: Array<{ url: string; label: string; naturalWidth: number; naturalHeight: number }> = [];
    const seenUrls = new Set<string>();

    // If an uploaded/custom image reference exists, lead the batch with it and fill remaining slots with distinct presets
    if (firstImageRef?.data.imageUrl) {
      batchPosters.push({
        url: firstImageRef.data.imageUrl,
        label: firstImageRef.title || '参考画面',
        naturalWidth: firstImageRef.data.naturalWidth ?? 1280,
        naturalHeight: firstImageRef.data.naturalHeight ?? 720,
      });
      seenUrls.add(firstImageRef.data.imageUrl);
    }

    for (let offset = 0; batchPosters.length < qty && offset < PRESET_IMAGES.length * 2; offset += 1) {
      const preset = PRESET_IMAGES[(startIdx + offset) % PRESET_IMAGES.length];
      if (!seenUrls.has(preset.url)) {
        seenUrls.add(preset.url);
        batchPosters.push({
          url: preset.url,
          label: preset.label,
          naturalWidth: preset.naturalWidth,
          naturalHeight: preset.naturalHeight,
        });
      }
    }

    const firstClip = batchPosters[0];
    const batchStamp = `${Date.now().toString(36)}_${nextGenCount}`;
    const videoGroup: VideoGroupItem[] | undefined =
      qty > 1
        ? batchPosters.map((clip, idx) => ({
            id: `vid_${batchStamp}_${idx}`,
            videoUrl: undefined,
            videoAssetId: undefined,
            videoPosterUrl: clip.url,
            isSimulatedVideo: true,
            videoTitle: summary.slice(0, 36),
            videoPromptSummary: summary,
            naturalWidth: clip.naturalWidth,
            naturalHeight: clip.naturalHeight,
            label: clip.label,
          }))
        : undefined;

    const chosenRatio = targetNode.data.aspectRatio || '16:9';
    const dims = getDimensionsForAspectRatio(chosenRatio);

    return {
      status: 'ready',
      width: dims.width,
      height: dims.height,
      data: {
        ...targetNode.data,
        mediaSource: 'generated',
        generationCount: nextGenCount,
        isSimulatedVideo: true,
        videoUrl: undefined,
        videoAssetId: undefined,
        videoPosterUrl: firstClip.url,
        videoTitle: summary.slice(0, 36),
        videoPromptSummary: summary,
        naturalWidth: firstClip.naturalWidth,
        naturalHeight: firstClip.naturalHeight,
        videoGroup,
        activeVideoIndex: videoGroup ? 0 : undefined,
      },
    };
  }

  // Text node generation
  const contextLine = refNames ? `【引用素材】${refNames}\n` : '';
  const refSnippet = textRefs.length > 0 ? `结合上游文本「${textRefs[0].slice(0, 40)}」的语境，` : '';
  const topic = cleanPrompt || '空间视觉叙事与品牌美学';
  const versionSuffix = nextGenCount > 1 ? `（第 ${nextGenCount} 版迭代）` : '';
  const generatedText = `${contextLine}${refSnippet}围绕「${topic}」生成的创意方案${versionSuffix}：\n\n1. 核心意象：以克制的暗调光影衬托主体的东方留白感与建筑秩序，营造静谧而富有张力的呼吸节奏。\n2. 镜头语言：中景缓慢推进（Dolly In），逆光轮廓勾勒细节质感，色彩保持低饱和暖金与冷石板对比。\n3. 文案点题：在无垠空间中，让每一次连接都成为灵感的折射。`;
  const generatedHtml = `<h3>${topic}${versionSuffix}</h3>${
    refNames ? `<p><strong>引用素材：</strong>${refNames}</p>` : ''
  }<p>${refSnippet}为您构思如下创意脚本与视觉方案：</p><ul><li><strong>核心意象：</strong>以克制的暗调光影衬托主体的留白秩序，营造静谧而富有张力的视觉呼吸感。</li><li><strong>镜头语言：</strong>中景缓慢推进（Dolly In），暖金侧逆光勾勒质感，冷调石板背景强化纵深层次。</li><li><strong>品牌点题：</strong>在无垠空间画布中，让每一次节点连接都成为灵感的折射。</li></ul>`;

  return {
    status: 'ready',
    data: {
      ...targetNode.data,
      mediaSource: 'generated',
      generationCount: nextGenCount,
      textContent: generatedText,
      richHtml: generatedHtml,
    },
  };
}
