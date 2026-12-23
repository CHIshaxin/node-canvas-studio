import { CanvasNode, PersistedCanvasSnapshot } from '../types/canvas';

export const LEGACY_STORAGE_KEY = 'ai-infinite-canvas-studio-v2';
const REGISTRY_KEY = 'ai-infinite-canvas-registry-v1';
const SNAPSHOT_PREFIX = 'ai-infinite-canvas-item-v1:';

export interface CanvasWorkspaceMeta {
  id: string;
  title: string;
  isCustomTitle: boolean;
  nodeCount: number;
  edgeCount: number;
  updatedAt: number;
}

export interface CanvasRegistryState {
  version: 1;
  activeCanvasId: string;
  canvases: CanvasWorkspaceMeta[];
}

export const DEFAULT_CANVAS_TITLE = '未命名画布';

const GENERIC_NODE_TITLES = new Set([
  'image',
  'video',
  'text',
  'note',
  'annotation',
  'frame',
  'group',
  'container',
  '图片',
  '图片节点',
  '视频',
  '视频节点',
  '文本',
  '文本节点',
  '便签',
  '注释',
  '便签注释',
  '分组',
  '容器',
  '分组容器',
  '未命名',
]);

function snapshotKey(id: string): string {
  return `${SNAPSHOT_PREFIX}${id}`;
}

export function createCanvasId(): string {
  return `canvas-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function cleanSnippet(raw: string, maxLen = 16): string {
  const plain = raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return '';
  const chars = Array.from(plain);
  return chars.length > maxLen ? `${chars.slice(0, maxLen).join('').trim()}…` : plain;
}

function isMeaningfulTitle(title: string | undefined): title is string {
  if (!title) return false;
  const trimmed = title.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (GENERIC_NODE_TITLES.has(lower)) return false;
  if (/^(图片|视频|文本|注释|便签|分组|容器|image|video|text|note|group|frame)\s*[#-]?\d+$/i.test(trimmed)) {
    return false;
  }
  return true;
}

export function deriveCanvasTitle(nodes: CanvasNode[]): string {
  if (nodes.length === 0) return DEFAULT_CANVAS_TITLE;

  // 1. Prefer user-authored text or annotation snippet
  for (const n of nodes) {
    if (n.type === 'text' || n.type === 'annotation') {
      const snippet = cleanSnippet(n.data.textContent || n.data.richHtml || '');
      if (snippet) return snippet;
    }
  }

  // 2. Next prefer first non-empty generative prompt
  for (const n of nodes) {
    const promptSnippet = cleanSnippet(n.data.promptText || n.data.videoPromptSummary || '');
    if (promptSnippet) return promptSnippet;
  }

  // 3. Next prefer first non-generic node/container/media title
  for (const n of nodes) {
    if (isMeaningfulTitle(n.title)) {
      const titleSnippet = cleanSnippet(n.title);
      if (titleSnippet) return titleSnippet;
    }
  }

  // 4. Fallback summary based on node composition
  const types = new Set(nodes.map((n) => n.type));
  const hasImage = types.has('image');
  const hasVideo = types.has('video');
  const hasText = types.has('text') || types.has('annotation');

  if (hasImage && hasVideo) return '图文视频画布';
  if (hasImage && hasText) return '图文创作画布';
  if (hasVideo && hasText) return '视频脚本画布';
  if (hasImage) return nodes.length > 1 ? `${nodes.length} 张图片草稿` : '图片草稿';
  if (hasVideo) return nodes.length > 1 ? `${nodes.length} 段视频草稿` : '视频草稿';
  if (hasText) return '文字灵感草稿';
  return '分组草稿';
}

export function loadCanvasSnapshotRaw(canvasId: string): PersistedCanvasSnapshot | null {
  try {
    const raw = localStorage.getItem(snapshotKey(canvasId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedCanvasSnapshot;
    if (
      parsed &&
      parsed.version === 1 &&
      Array.isArray(parsed.nodes) &&
      Array.isArray(parsed.edges) &&
      parsed.viewport &&
      typeof parsed.viewport.k === 'number'
    ) {
      return parsed;
    }
  } catch {
    // Ignore corrupted storage
  }
  return null;
}

export function saveCanvasSnapshotRaw(canvasId: string, snapshot: PersistedCanvasSnapshot): void {
  try {
    localStorage.setItem(snapshotKey(canvasId), JSON.stringify(snapshot));
  } catch {
    // Ignore quota errors
  }
}

export function deleteCanvasSnapshotRaw(canvasId: string): void {
  try {
    localStorage.removeItem(snapshotKey(canvasId));
  } catch {
    // Ignore storage errors
  }
}

export function saveCanvasRegistry(registry: CanvasRegistryState): void {
  try {
    localStorage.setItem(REGISTRY_KEY, JSON.stringify(registry));
  } catch {
    // Ignore quota errors
  }
}

export function createEmptyCanvasMeta(id = createCanvasId()): CanvasWorkspaceMeta {
  return {
    id,
    title: DEFAULT_CANVAS_TITLE,
    isCustomTitle: false,
    nodeCount: 0,
    edgeCount: 0,
    updatedAt: Date.now(),
  };
}

export function loadOrInitCanvasRegistry(): CanvasRegistryState {
  try {
    const raw = localStorage.getItem(REGISTRY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as CanvasRegistryState;
      if (
        parsed &&
        parsed.version === 1 &&
        Array.isArray(parsed.canvases) &&
        parsed.canvases.length > 0
      ) {
        const activeExists = parsed.canvases.some((c) => c.id === parsed.activeCanvasId);
        return {
          version: 1,
          activeCanvasId: activeExists ? parsed.activeCanvasId : parsed.canvases[0].id,
          canvases: parsed.canvases,
        };
      }
    }
  } catch {
    // Ignore corrupted registry and migrate/initialize below
  }

  // Migrate existing single-canvas data seamlessly if present
  const firstId = createCanvasId();
  let migratedNodeCount = 0;
  let migratedEdgeCount = 0;
  let migratedTitle = DEFAULT_CANVAS_TITLE;

  try {
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as PersistedCanvasSnapshot;
      if (
        legacy &&
        legacy.version === 1 &&
        Array.isArray(legacy.nodes) &&
        Array.isArray(legacy.edges) &&
        legacy.viewport
      ) {
        saveCanvasSnapshotRaw(firstId, legacy);
        migratedNodeCount = legacy.nodes.length;
        migratedEdgeCount = legacy.edges.length;
        migratedTitle = deriveCanvasTitle(legacy.nodes);
      }
    }
  } catch {
    // Ignore corrupted legacy data
  }

  const initialRegistry: CanvasRegistryState = {
    version: 1,
    activeCanvasId: firstId,
    canvases: [
      {
        id: firstId,
        title: migratedTitle,
        isCustomTitle: false,
        nodeCount: migratedNodeCount,
        edgeCount: migratedEdgeCount,
        updatedAt: Date.now(),
      },
    ],
  };

  saveCanvasRegistry(initialRegistry);
  return initialRegistry;
}

export function collectAllCanvasMediaAssetIds(
  canvasIds: string[],
  activeCanvasId: string,
  activeAssetIds: Set<string>
): Set<string> {
  const combined = new Set(activeAssetIds);
  for (const id of canvasIds) {
    if (id === activeCanvasId) continue;
    const snap = loadCanvasSnapshotRaw(id);
    if (!snap) continue;
    for (const n of snap.nodes) {
      if (n.data.imageAssetId) combined.add(n.data.imageAssetId);
      if (n.data.videoAssetId) combined.add(n.data.videoAssetId);
      if (n.data.originalImageAssetId) combined.add(n.data.originalImageAssetId);
      if (n.data.imageGroup) {
        for (const item of n.data.imageGroup) {
          if (item.imageAssetId) combined.add(item.imageAssetId);
          if (item.originalImageAssetId) combined.add(item.originalImageAssetId);
        }
      }
      if (n.data.videoGroup) {
        for (const item of n.data.videoGroup) {
          if (item.videoAssetId) combined.add(item.videoAssetId);
        }
      }
    }
  }
  return combined;
}
