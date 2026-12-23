import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_SHOWCASE_EDGES,
  DEFAULT_SHOWCASE_NODES,
  DEFAULT_TAG_CATALOG,
  TAG_COLOR_ORDER,
  applyActiveImageIndex,
  applyActiveVideoIndex,
  canCanvasNodesConnect,
  canNodeAcceptIncomingConnection,
  createNodeDefaults,
  normalizeNodeFixedShortEdge,
  simulateNodeGeneration,
  syncActiveImageIntoGroup,
  syncActiveVideoIntoGroup,
} from '../data/presets';
import {
  CanvasEdge,
  CanvasNode,
  CanvasNodeData,
  CanvasTag,
  NodeType,
  PersistedCanvasSnapshot,
  PromptToken,
  TagColorId,
  TagFilterMode,
  ViewportState,
} from '../types/canvas';
import { CanvasGraphState, useCommandHistory } from './useCommandHistory';
import { loadMediaObjectUrl, pruneUnusedMediaAssets } from '../utils/mediaStore';
import {
  collectAllCanvasMediaAssetIds,
  deriveCanvasTitle,
  loadCanvasSnapshotRaw,
  saveCanvasSnapshotRaw,
} from '../utils/canvasRegistry';

const STORAGE_KEY = 'ai-infinite-canvas-studio-v2';
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 3.0;
export const GRID_SIZE = 24;

export interface UploadedReferenceDraft {
  type: 'image' | 'video';
  title: string;
  width: number;
  height: number;
  data: Partial<CanvasNodeData>;
}

export type NodeAlignment = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

export function snapToGridValue(value: number, enabled: boolean): number {
  return enabled ? Math.round(value / GRID_SIZE) * GRID_SIZE : value;
}

export function collectDescendantIds(nodes: CanvasNode[], rootIds: string[]): Set<string> {
  const result = new Set<string>();
  const queue = [...rootIds];
  while (queue.length > 0) {
    const parentId = queue.shift()!;
    for (const n of nodes) {
      if (n.parentId === parentId && !result.has(n.id)) {
        result.add(n.id);
        queue.push(n.id);
      }
    }
  }
  return result;
}

export function getHiddenNodeIds(nodes: CanvasNode[]): Set<string> {
  const collapsedRoots = nodes
    .filter((n) => n.type === 'container' && n.data.collapsed)
    .map((n) => n.id);
  if (collapsedRoots.length === 0) return new Set();
  return collectDescendantIds(nodes, collapsedRoots);
}

export function getTopmostCollapsedAncestor(
  nodeId: string,
  nodeMap: Map<string, CanvasNode>
): CanvasNode | null {
  let curr = nodeMap.get(nodeId);
  let collapsedAncestor: CanvasNode | null = null;
  const visited = new Set<string>();
  while (curr && curr.parentId && !visited.has(curr.id)) {
    visited.add(curr.id);
    const parent = nodeMap.get(curr.parentId);
    if (!parent) break;
    if (parent.type === 'container' && parent.data.collapsed) {
      collapsedAncestor = parent;
    }
    curr = parent;
  }
  return collapsedAncestor;
}

export function findDropTargetContainer(
  nodes: CanvasNode[],
  movingNode: CanvasNode,
  excludedIds: Set<string>,
  overrideCenter?: { x: number; y: number }
): CanvasNode | null {
  const hiddenIds = getHiddenNodeIds(nodes);
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const cx = overrideCenter ? overrideCenter.x : movingNode.x + movingNode.width / 2;
  const cy = overrideCenter ? overrideCenter.y : movingNode.y + movingNode.height / 2;

  const getDepth = (id: string): number => {
    let depth = 0;
    let curr = nodeMap.get(id);
    const seen = new Set<string>();
    while (curr?.parentId && !seen.has(curr.id)) {
      seen.add(curr.id);
      depth++;
      curr = nodeMap.get(curr.parentId);
    }
    return depth;
  };

  let best: CanvasNode | null = null;
  let bestDepth = -1;
  let bestArea = Infinity;

  for (const c of nodes) {
    if (
      c.type !== 'container' ||
      c.data.collapsed ||
      excludedIds.has(c.id) ||
      hiddenIds.has(c.id)
    ) {
      continue;
    }
    const inside = cx >= c.x && cx <= c.x + c.width && cy >= c.y && cy <= c.y + c.height;
    if (!inside) continue;

    const depth = getDepth(c.id);
    const area = c.width * c.height;
    if (depth > bestDepth || (depth === bestDepth && area < bestArea)) {
      best = c;
      bestDepth = depth;
      bestArea = area;
    }
  }

  return best;
}

export function getCombinedHiddenNodeIds(
  nodes: CanvasNode[],
  activeTagFilters: string[],
  filterMode: TagFilterMode
): Set<string> {
  const collapsedHidden = getHiddenNodeIds(nodes);
  if (activeTagFilters.length === 0) return collapsedHidden;

  const filterSet = new Set(activeTagFilters);
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const visibleIds = new Set<string>();

  const matchesFilter = (node: CanvasNode): boolean => {
    const tags = node.data.tags ?? [];
    if (tags.length === 0) return false;
    return filterMode === 'all'
      ? activeTagFilters.every((t) => tags.includes(t))
      : tags.some((t) => filterSet.has(t));
  };

  for (const node of nodes) {
    if (!matchesFilter(node)) continue;
    if (!collapsedHidden.has(node.id)) {
      visibleIds.add(node.id);
    }
    // Keep ancestor containers visible so matching descendants retain spatial group framing
    let currParentId = node.parentId;
    const seen = new Set<string>();
    while (currParentId && !seen.has(currParentId)) {
      seen.add(currParentId);
      if (!collapsedHidden.has(currParentId)) {
        visibleIds.add(currParentId);
      }
      currParentId = nodeMap.get(currParentId)?.parentId;
    }
  }

  const hidden = new Set<string>(collapsedHidden);
  for (const node of nodes) {
    if (!visibleIds.has(node.id)) {
      hidden.add(node.id);
    }
  }
  return hidden;
}

function synthesizeTagCatalog(nodes: CanvasNode[], explicitCatalog?: CanvasTag[]): CanvasTag[] {
  const result: CanvasTag[] = [];
  const seenNames = new Set<string>();

  if (Array.isArray(explicitCatalog)) {
    for (const tag of explicitCatalog) {
      const cleaned = tag.name?.trim();
      if (!cleaned || seenNames.has(cleaned)) continue;
      seenNames.add(cleaned);
      result.push({
        id: tag.id || `tag-${cleaned}`,
        name: cleaned,
        color: TAG_COLOR_ORDER.includes(tag.color) ? tag.color : 'blue',
      });
    }
  }

  for (const node of nodes) {
    for (const rawName of node.data.tags ?? []) {
      const cleaned = rawName.trim();
      if (!cleaned || seenNames.has(cleaned)) continue;
      seenNames.add(cleaned);
      const color = TAG_COLOR_ORDER[result.length % TAG_COLOR_ORDER.length];
      result.push({
        id: `tag-${Date.now()}-${result.length}-${Math.random().toString(36).slice(2, 5)}`,
        name: cleaned,
        color,
      });
    }
  }

  return result;
}

function sanitizeEdgesForNodes(nodes: CanvasNode[], edges: CanvasEdge[]): CanvasEdge[] {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  return edges.filter((edge) => {
    const source = nodeMap.get(edge.sourceId);
    const target = nodeMap.get(edge.targetId);
    if (!source || !target || source.id === target.id) return false;
    return canCanvasNodesConnect(source, target);
  });
}

function loadInitialSnapshot(canvasId?: string): PersistedCanvasSnapshot & { tagCatalog: CanvasTag[] } {
  try {
    let parsed: PersistedCanvasSnapshot | null = null;
    if (canvasId) {
      parsed = loadCanvasSnapshotRaw(canvasId);
    } else {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        parsed = JSON.parse(raw) as PersistedCanvasSnapshot;
      }
    }
    if (parsed) {
      if (
        parsed &&
        parsed.version === 1 &&
        Array.isArray(parsed.nodes) &&
        Array.isArray(parsed.edges) &&
        parsed.viewport &&
        typeof parsed.viewport.k === 'number'
      ) {
        const cleanedNodes = parsed.nodes.map((n) => {
          const base = n.status === 'generating' ? { ...n, status: 'idle' as const } : n;
          const nextData = { ...base.data };
          let nextStatus = base.status;

          // Clear dead blob: URLs from previous browser sessions; IndexedDB hydration restores them via asset IDs
          if (nextData.videoUrl?.startsWith('blob:')) {
            nextData.videoUrl = undefined;
            if (!nextData.videoAssetId && !nextData.isSimulatedVideo) {
              nextData.mediaSource = undefined;
              nextStatus = 'idle';
            }
          }
          if (nextData.imageUrl?.startsWith('blob:')) {
            nextData.imageUrl = undefined;
            if (!nextData.imageAssetId) {
              nextData.mediaSource = undefined;
              nextStatus = 'idle';
            }
          }
          if (nextData.originalImageUrl?.startsWith('blob:')) {
            nextData.originalImageUrl = undefined;
          }
          if (nextData.promptTokens && nextData.promptTokens.length > 0) {
            nextData.promptTokens = nextData.promptTokens
              .filter(
                (tok) =>
                  !(
                    base.type === 'image' &&
                    tok.kind === 'mention' &&
                    tok.nodeType === 'video'
                  )
              )
              .map((tok) =>
                tok.thumbnailUrl?.startsWith('blob:')
                  ? { ...tok, thumbnailUrl: undefined }
                  : tok
              );
          }

          return normalizeNodeFixedShortEdge({
            ...base,
            status: nextStatus,
            data: nextData,
          });
        });
        const sanitizedEdges = sanitizeEdgesForNodes(cleanedNodes, parsed.edges);
        return {
          ...parsed,
          nodes: cleanedNodes,
          edges: sanitizedEdges,
          tagCatalog: synthesizeTagCatalog(
            cleanedNodes,
            Array.isArray(parsed.tagCatalog) ? parsed.tagCatalog : DEFAULT_TAG_CATALOG
          ),
        };
      }
    }
  } catch {
    // Ignore corrupted storage and fallback to showcase
  }
  return {
    version: 1,
    viewport: { x: 0, y: 0, k: 1.0 },
    nodes: DEFAULT_SHOWCASE_NODES,
    edges: DEFAULT_SHOWCASE_EDGES,
    tagCatalog: DEFAULT_TAG_CATALOG,
  };
}

export interface MutationOptions {
  recordHistory?: boolean;
  historyLabel?: string;
}

export interface CanvasSummaryPayload {
  canvasId: string;
  derivedTitle: string;
  nodeCount: number;
  edgeCount: number;
}

export interface UseCanvasStateOptions {
  canvasId?: string;
  allCanvasIds?: string[];
  onSummaryChange?: (summary: CanvasSummaryPayload) => void;
}

export function useCanvasState(options?: UseCanvasStateOptions) {
  const canvasId = options?.canvasId;
  const allCanvasIdsRef = useRef<string[]>(options?.allCanvasIds ?? []);
  allCanvasIdsRef.current = options?.allCanvasIds ?? [];
  const onSummaryChangeRef = useRef(options?.onSummaryChange);
  onSummaryChangeRef.current = options?.onSummaryChange;

  const initial = useMemo(() => loadInitialSnapshot(canvasId), [canvasId]);

  const [viewport, setViewport] = useState<ViewportState>(initial.viewport);
  const [nodes, setNodes] = useState<CanvasNode[]>(initial.nodes);
  const [edges, setEdges] = useState<CanvasEdge[]>(initial.edges);
  const [tagCatalog, setTagCatalog] = useState<CanvasTag[]>(initial.tagCatalog);
  const [activeTagFilters, setActiveTagFilters] = useState<string[]>([]);
  const [tagFilterMode, setTagFilterMode] = useState<TagFilterMode>('any');
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [snapToGrid, setSnapToGrid] = useState<boolean>(initial.snapToGrid ?? true);

  // Synchronous graph state ref prevents stale closures during rapid commands & history commits
  const stateRef = useRef<CanvasGraphState>({
    nodes: initial.nodes,
    edges: initial.edges,
    tagCatalog: initial.tagCatalog,
  });
  const generationEpochRef = useRef(0);

  const history = useCommandHistory();
  const { pushCommand, popUndo, popRedo } = history;

  const setSelectedNodeId = useCallback((id: string | null) => {
    setSelectedNodeIds(id ? [id] : []);
  }, []);

  const applyGraphMutation = useCallback(
    (
      defaultLabel: string,
      mutator: (curr: CanvasGraphState) => CanvasGraphState,
      options?: MutationOptions
    ) => {
      const prev = stateRef.current;
      const next = mutator(prev);
      if (
        next.nodes === prev.nodes &&
        next.edges === prev.edges &&
        next.tagCatalog === prev.tagCatalog
      ) {
        return;
      }

      stateRef.current = next;
      setNodes(next.nodes);
      setEdges(next.edges);
      setTagCatalog(next.tagCatalog);

      if (options?.recordHistory !== false) {
        pushCommand(options?.historyLabel ?? defaultLabel, prev, next);
      }
    },
    [pushCommand]
  );

  const captureSnapshot = useCallback((): CanvasGraphState => stateRef.current, []);

  const commitSnapshot = useCallback(
    (before: CanvasGraphState, label: string): boolean => {
      return pushCommand(label, before, stateRef.current);
    },
    [pushCommand]
  );

  const reconcileSelection = useCallback(
    (prevGraph: CanvasGraphState, targetGraph: CanvasGraphState) => {
      const prevNodeIds = new Set(prevGraph.nodes.map((n) => n.id));
      const targetNodeIds = new Set(targetGraph.nodes.map((n) => n.id));
      const targetEdgeIds = new Set(targetGraph.edges.map((e) => e.id));

      const newlyAppeared = targetGraph.nodes
        .filter((n) => !prevNodeIds.has(n.id))
        .map((n) => n.id);

      if (newlyAppeared.length > 0) {
        setSelectedNodeIds(newlyAppeared);
      } else {
        setSelectedNodeIds((prev) => prev.filter((id) => targetNodeIds.has(id)));
      }
      setSelectedEdgeId((prev) => (prev && targetEdgeIds.has(prev) ? prev : null));
    },
    []
  );

  const undo = useCallback((): string | null => {
    const cmd = popUndo();
    if (!cmd) return null;
    generationEpochRef.current += 1;
    const prev = stateRef.current;
    stateRef.current = cmd.before;
    setNodes(cmd.before.nodes);
    setEdges(cmd.before.edges);
    setTagCatalog(cmd.before.tagCatalog);
    reconcileSelection(prev, cmd.before);
    return cmd.label;
  }, [popUndo, reconcileSelection]);

  const redo = useCallback((): string | null => {
    const cmd = popRedo();
    if (!cmd) return null;
    generationEpochRef.current += 1;
    const prev = stateRef.current;
    stateRef.current = cmd.after;
    setNodes(cmd.after.nodes);
    setEdges(cmd.after.edges);
    setTagCatalog(cmd.after.tagCatalog);
    reconcileSelection(prev, cmd.after);
    return cmd.label;
  }, [popRedo, reconcileSelection]);

  // Hydrate persisted uploaded video & image blobs from IndexedDB on initial page load
  useEffect(() => {
    let cancelled = false;
    const initialNodes = stateRef.current.nodes;
    const activeAssetIds = new Set<string>();
    const pendingAssetIds = new Set<string>();

    for (const n of initialNodes) {
      if (n.data.videoAssetId) {
        activeAssetIds.add(n.data.videoAssetId);
        if (!n.data.videoUrl) pendingAssetIds.add(n.data.videoAssetId);
      }
      if (n.data.imageAssetId) {
        activeAssetIds.add(n.data.imageAssetId);
        if (!n.data.imageUrl) pendingAssetIds.add(n.data.imageAssetId);
      }
      if (n.data.originalImageAssetId) {
        activeAssetIds.add(n.data.originalImageAssetId);
        if (!n.data.originalImageUrl) pendingAssetIds.add(n.data.originalImageAssetId);
      }
      if (n.data.imageGroup && n.data.imageGroup.length > 0) {
        for (const item of n.data.imageGroup) {
          if (item.imageAssetId) {
            activeAssetIds.add(item.imageAssetId);
            if (!item.imageUrl) pendingAssetIds.add(item.imageAssetId);
          }
          if (item.originalImageAssetId) {
            activeAssetIds.add(item.originalImageAssetId);
            if (!item.originalImageUrl) pendingAssetIds.add(item.originalImageAssetId);
          }
        }
      }
      if (n.data.videoGroup && n.data.videoGroup.length > 0) {
        for (const item of n.data.videoGroup) {
          if (item.videoAssetId) {
            activeAssetIds.add(item.videoAssetId);
            if (!item.videoUrl) pendingAssetIds.add(item.videoAssetId);
          }
        }
      }
    }

    const hydrate = async () => {
      if (pendingAssetIds.size > 0) {
        const resolved = new Map<string, string>();
        await Promise.all(
          Array.from(pendingAssetIds).map(async (assetId) => {
            const url = await loadMediaObjectUrl(assetId);
            if (url) resolved.set(assetId, url);
          })
        );

        if (!cancelled) {
          const curr = stateRef.current;
          let changed = false;
          const nextNodes = curr.nodes.map((n) => {
            let nextData = n.data;
            let nextStatus = n.status;

            if (n.data.videoAssetId && !n.data.videoUrl) {
              const url = resolved.get(n.data.videoAssetId);
              if (url) {
                nextData = { ...nextData, videoUrl: url };
                changed = true;
              } else {
                nextData = {
                  ...nextData,
                  videoAssetId: undefined,
                  mediaSource: undefined,
                };
                nextStatus = 'idle';
                changed = true;
              }
            }

            if (n.data.imageAssetId && !n.data.imageUrl) {
              const url = resolved.get(n.data.imageAssetId);
              if (url) {
                nextData = { ...nextData, imageUrl: url };
                changed = true;
              } else {
                nextData = {
                  ...nextData,
                  imageAssetId: undefined,
                  mediaSource: undefined,
                };
                nextStatus = 'idle';
                changed = true;
              }
            }

            if (n.data.originalImageAssetId && !n.data.originalImageUrl) {
              const origUrl = resolved.get(n.data.originalImageAssetId);
              if (origUrl) {
                nextData = { ...nextData, originalImageUrl: origUrl };
                changed = true;
              } else {
                nextData = {
                  ...nextData,
                  originalImageAssetId: undefined,
                };
                changed = true;
              }
            }

            if (nextData.imageGroup && nextData.imageGroup.length > 0) {
              let groupChanged = false;
              const nextGroup = nextData.imageGroup.map((item) => {
                let nextItem = item;
                if (item.imageAssetId && !item.imageUrl) {
                  const url = resolved.get(item.imageAssetId);
                  nextItem = url
                    ? { ...nextItem, imageUrl: url }
                    : { ...nextItem, imageAssetId: undefined };
                  groupChanged = true;
                }
                if (item.originalImageAssetId && !item.originalImageUrl) {
                  const origUrl = resolved.get(item.originalImageAssetId);
                  nextItem = origUrl
                    ? { ...nextItem, originalImageUrl: origUrl }
                    : { ...nextItem, originalImageAssetId: undefined };
                  groupChanged = true;
                }
                return nextItem;
              });
              if (groupChanged) {
                nextData = { ...nextData, imageGroup: nextGroup };
                changed = true;
              }
            }

            if (nextData.videoGroup && nextData.videoGroup.length > 0) {
              let vGroupChanged = false;
              const nextVGroup = nextData.videoGroup.map((item) => {
                if (item.videoAssetId && !item.videoUrl) {
                  const url = resolved.get(item.videoAssetId);
                  vGroupChanged = true;
                  return url ? { ...item, videoUrl: url } : { ...item, videoAssetId: undefined };
                }
                return item;
              });
              if (vGroupChanged) {
                nextData = { ...nextData, videoGroup: nextVGroup };
                changed = true;
              }
            }

            return nextData !== n.data || nextStatus !== n.status
              ? { ...n, status: nextStatus, data: nextData }
              : n;
          });

          if (changed) {
            const nextGraph: CanvasGraphState = { ...curr, nodes: nextNodes };
            stateRef.current = nextGraph;
            setNodes(nextNodes);
          }
        }
      }

      // Safely prune orphaned IndexedDB blobs across ALL saved canvases on boot
      const protectedIds = canvasId
        ? collectAllCanvasMediaAssetIds(allCanvasIdsRef.current, canvasId, activeAssetIds)
        : activeAssetIds;
      pruneUnusedMediaAssets(protectedIds).catch(() => {});
    };

    hydrate();
    return () => {
      cancelled = true;
    };
  }, [canvasId]);

  // Auto-save to localStorage (keep payload lightweight by storing asset IDs instead of blob/heavy data URLs)
  useEffect(() => {
    try {
      const storageNodes = nodes.map((n) => {
        const nextData = { ...n.data };
        if (nextData.videoAssetId && nextData.videoUrl?.startsWith('blob:')) {
          nextData.videoUrl = undefined;
        }
        if (
          nextData.imageAssetId &&
          (nextData.imageUrl?.startsWith('blob:') || nextData.imageUrl?.startsWith('data:'))
        ) {
          nextData.imageUrl = undefined;
        }
        if (
          nextData.originalImageAssetId &&
          (nextData.originalImageUrl?.startsWith('blob:') ||
            nextData.originalImageUrl?.startsWith('data:'))
        ) {
          nextData.originalImageUrl = undefined;
        }
        if (nextData.imageGroup && nextData.imageGroup.length > 0) {
          nextData.imageGroup = nextData.imageGroup.map((item) => {
            const nextItem = { ...item };
            if (
              nextItem.imageAssetId &&
              (nextItem.imageUrl?.startsWith('blob:') || nextItem.imageUrl?.startsWith('data:'))
            ) {
              nextItem.imageUrl = undefined;
            }
            if (
              nextItem.originalImageAssetId &&
              (nextItem.originalImageUrl?.startsWith('blob:') ||
                nextItem.originalImageUrl?.startsWith('data:'))
            ) {
              nextItem.originalImageUrl = undefined;
            }
            return nextItem;
          });
        }
        if (nextData.videoGroup && nextData.videoGroup.length > 0) {
          nextData.videoGroup = nextData.videoGroup.map((item) => {
            if (item.videoAssetId && item.videoUrl?.startsWith('blob:')) {
              return { ...item, videoUrl: undefined };
            }
            return item;
          });
        }
        if (nextData.promptTokens && nextData.promptTokens.length > 0) {
          nextData.promptTokens = nextData.promptTokens.map((tok) =>
            tok.thumbnailUrl?.startsWith('blob:')
              ? { ...tok, thumbnailUrl: undefined }
              : tok
          );
        }
        return { ...n, data: nextData };
      });
      const snapshot: PersistedCanvasSnapshot = {
        version: 1,
        viewport,
        nodes: storageNodes,
        edges,
        tagCatalog,
        snapToGrid,
      };
      if (canvasId) {
        saveCanvasSnapshotRaw(canvasId, snapshot);
        onSummaryChangeRef.current?.({
          canvasId,
          derivedTitle: deriveCanvasTitle(nodes),
          nodeCount: nodes.length,
          edgeCount: edges.length,
        });
      } else {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
      }
    } catch {
      // Ignore quota errors (e.g. very large uploaded media)
    }
  }, [canvasId, viewport, nodes, edges, tagCatalog, snapToGrid]);

  const toggleSnapToGrid = useCallback(() => {
    setSnapToGrid((prev) => !prev);
  }, []);

  // Coordinate conversions
  const screenToWorld = useCallback(
    (screenX: number, screenY: number) => ({
      x: (screenX - viewport.x) / viewport.k,
      y: (screenY - viewport.y) / viewport.k,
    }),
    [viewport]
  );

  const worldToScreen = useCallback(
    (worldX: number, worldY: number) => ({
      x: worldX * viewport.k + viewport.x,
      y: worldY * viewport.k + viewport.y,
    }),
    [viewport]
  );

  const panBy = useCallback((dx: number, dy: number) => {
    setViewport((prev) => ({
      ...prev,
      x: prev.x + dx,
      y: prev.y + dy,
    }));
  }, []);

  const setViewportPosition = useCallback((x: number, y: number) => {
    setViewport((prev) => ({
      ...prev,
      x,
      y,
    }));
  }, []);

  const setViewportState = useCallback((next: ViewportState) => {
    setViewport({
      x: next.x,
      y: next.y,
      k: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next.k)),
    });
  }, []);

  const zoomAtPoint = useCallback((screenX: number, screenY: number, deltaY: number) => {
    setViewport((prev) => {
      const zoomFactor = Math.exp(-deltaY * 0.0014);
      const nextK = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev.k * zoomFactor));
      if (Math.abs(nextK - prev.k) < 0.0001) return prev;
      const worldX = (screenX - prev.x) / prev.k;
      const worldY = (screenY - prev.y) / prev.k;
      return {
        k: nextK,
        x: screenX - worldX * nextK,
        y: screenY - worldY * nextK,
      };
    });
  }, []);

  const setZoomStep = useCallback((targetK: number, centerX: number, centerY: number) => {
    setViewport((prev) => {
      const nextK = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, targetK));
      const worldX = (centerX - prev.x) / prev.k;
      const worldY = (centerY - prev.y) / prev.k;
      return {
        k: nextK,
        x: centerX - worldX * nextK,
        y: centerY - worldY * nextK,
      };
    });
  }, []);

  const fitToView = useCallback(
    (containerWidth: number, containerHeight: number) => {
      if (nodes.length === 0) {
        setViewport({ x: containerWidth / 2 - 200, y: containerHeight / 2 - 150, k: 1 });
        return;
      }
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const n of nodes) {
        minX = Math.min(minX, n.x);
        minY = Math.min(
          minY,
          n.type === 'container' || n.type === 'annotation' ? n.y : n.y - 36
        );
        maxX = Math.max(maxX, n.x + n.width);
        maxY = Math.max(maxY, n.y + n.height);
      }
      const contentW = Math.max(200, maxX - minX);
      const contentH = Math.max(200, maxY - minY);
      const padding = 120;
      const scaleX = (containerWidth - padding * 2) / contentW;
      const scaleY = (containerHeight - padding * 2 - 110) / contentH;
      const nextK = Math.min(1.2, Math.max(MIN_ZOOM, Math.min(scaleX, scaleY)));
      const centerX = minX + contentW / 2;
      const centerY = minY + contentH / 2;
      setViewport({
        k: nextK,
        x: containerWidth / 2 - centerX * nextK,
        y: (containerHeight - 70) / 2 - centerY * nextK,
      });
    },
    [nodes]
  );

  // Node operations
  const addNode = useCallback(
    (
      type: NodeType,
      worldX: number,
      worldY: number,
      overrides?: Partial<CanvasNode> & {
        data?: Partial<CanvasNodeData>;
        connectFromId?: string;
        connectToId?: string;
      }
    ): CanvasNode => {
      const id = `node-${type}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const curr = stateRef.current;
      const sameTypeCount = curr.nodes.filter((n) => n.type === type).length + 1;
      const defaults = createNodeDefaults(type, sameTypeCount);
      const newNode: CanvasNode = {
        id,
        type,
        title: overrides?.title ?? defaults.title,
        x: Math.round(snapToGridValue(worldX, snapToGrid)),
        y: Math.round(snapToGridValue(worldY, snapToGrid)),
        width: overrides?.width ?? defaults.width,
        height: overrides?.height ?? defaults.height,
        status: overrides?.status ?? defaults.status,
        data: {
          ...defaults.data,
          ...(overrides?.data ?? {}),
        },
      };
      const connectFromId = overrides?.connectFromId;
      const connectToId = overrides?.connectToId;
      const hasConnection = Boolean(connectFromId || connectToId);
      applyGraphMutation(hasConnection ? '创建并连线节点' : '创建节点', (prev) => {
        const sourceNode = connectFromId ? prev.nodes.find((n) => n.id === connectFromId) : null;
        const targetNode = connectToId ? prev.nodes.find((n) => n.id === connectToId) : null;
        const allowOutgoing =
          Boolean(connectFromId && connectFromId !== id && sourceNode) &&
          canCanvasNodesConnect(sourceNode!, newNode);
        const allowIncoming =
          Boolean(connectToId && connectToId !== id && targetNode) &&
          canCanvasNodesConnect(newNode, targetNode!);
        const nextEdges = [...prev.edges];
        if (allowOutgoing) {
          nextEdges.push({
            id: `edge-${connectFromId}-${id}-${Date.now()}`,
            sourceId: connectFromId!,
            targetId: id,
          });
        } else if (allowIncoming) {
          nextEdges.push({
            id: `edge-${id}-${connectToId}-${Date.now()}`,
            sourceId: id,
            targetId: connectToId!,
          });
        }
        return {
          ...prev,
          nodes: [...prev.nodes, newNode],
          edges: nextEdges,
        };
      });

      setSelectedNodeId(id);
      setSelectedEdgeId(null);
      return newNode;
    },
    [snapToGrid, applyGraphMutation, setSelectedNodeId]
  );

  const addUploadedReferencesForNode = useCallback(
    (
      targetNodeId: string,
      items: UploadedReferenceDraft[],
      anchor?: { x: number; y: number }
    ): CanvasNode[] => {
      if (!targetNodeId || items.length === 0) return [];
      const createdNodes: CanvasNode[] = [];
      const now = Date.now();
      const GAP_X = 110;
      const GAP_Y = 36;

      applyGraphMutation(
        items.length > 1 ? '上传并关联多个素材' : '上传并关联素材',
        (prev) => {
          const targetNode = prev.nodes.find((n) => n.id === targetNodeId);
          if (!targetNode) return prev;

          const nodeMap = new Map(prev.nodes.map((n) => [n.id, n]));
          const existingLeftUpstreams = prev.edges
            .filter((e) => e.targetId === targetNodeId)
            .map((e) => nodeMap.get(e.sourceId))
            .filter(
              (n): n is CanvasNode =>
                Boolean(n) && n!.x + n!.width <= targetNode.x + 24
            );

          let imgCount = prev.nodes.filter((n) => n.type === 'image').length;
          let vidCount = prev.nodes.filter((n) => n.type === 'video').length;

          const totalBatchHeight =
            items.reduce((sum, item) => sum + item.height, 0) +
            Math.max(0, items.length - 1) * GAP_Y;

          let cursorY = anchor
            ? anchor.y - totalBatchHeight / 2
            : existingLeftUpstreams.length > 0
            ? Math.max(...existingLeftUpstreams.map((n) => n.y + n.height)) + GAP_Y
            : targetNode.y + targetNode.height / 2 - totalBatchHeight / 2;

          const nextNodesToAdd: CanvasNode[] = [];
          const nextEdgesToAdd: CanvasEdge[] = [];

          items.forEach((item, idx) => {
            const countIndex = item.type === 'image' ? ++imgCount : ++vidCount;
            const defaults = createNodeDefaults(item.type, countIndex);
            const id = `node-${item.type}-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
            const rawX = anchor ? anchor.x - item.width / 2 : targetNode.x - GAP_X - item.width;
            const x = Math.round(snapToGridValue(rawX, snapToGrid));
            const y = Math.round(snapToGridValue(cursorY, snapToGrid));

            const newNode: CanvasNode = {
              id,
              type: item.type,
              title: item.title || defaults.title,
              x,
              y,
              width: item.width,
              height: item.height,
              status: 'ready',
              data: {
                ...defaults.data,
                ...item.data,
                mediaSource: 'uploaded',
              },
            };

            if (!canCanvasNodesConnect(newNode, targetNode)) {
              return;
            }

            nextNodesToAdd.push(newNode);
            nextEdgesToAdd.push({
              id: `edge-${id}-${targetNodeId}-${now}-${idx}`,
              sourceId: id,
              targetId: targetNodeId,
            });
            createdNodes.push(newNode);
            cursorY = y + item.height + GAP_Y;
          });

          if (nextNodesToAdd.length === 0) return prev;

          return {
            ...prev,
            nodes: [...prev.nodes, ...nextNodesToAdd],
            edges: [...prev.edges, ...nextEdgesToAdd],
          };
        }
      );

      return createdNodes;
    },
    [snapToGrid, applyGraphMutation]
  );

  const updateNode = useCallback(
    (id: string, updater: (node: CanvasNode) => CanvasNode, options?: MutationOptions) => {
      const prunedEdgeIds = new Set<string>();
      applyGraphMutation(
        options?.historyLabel ?? '更新节点',
        (prev) => {
          let updatedTarget: CanvasNode | null = null;
          const nextNodes = prev.nodes.map((n) => {
            if (n.id !== id) return n;
            const updated = updater(n);
            let finalNode = updated;
            if (
              updated.type === 'image' &&
              updated.data.imageGroup &&
              updated.data.imageGroup.length > 1 &&
              updated.data.imageGroup === n.data.imageGroup &&
              updated.data.activeImageIndex === n.data.activeImageIndex
            ) {
              finalNode = {
                ...updated,
                data: syncActiveImageIntoGroup(updated.data),
              };
            } else if (
              updated.type === 'video' &&
              updated.data.videoGroup &&
              updated.data.videoGroup.length > 1 &&
              updated.data.videoGroup === n.data.videoGroup &&
              updated.data.activeVideoIndex === n.data.activeVideoIndex
            ) {
              finalNode = {
                ...updated,
                data: syncActiveVideoIntoGroup(updated.data),
              };
            }
            updatedTarget = finalNode;
            return finalNode;
          });

          let nextEdges = prev.edges;
          if (updatedTarget && !canNodeAcceptIncomingConnection(updatedTarget)) {
            const removed = prev.edges.filter((e) => e.targetId === id);
            if (removed.length > 0) {
              for (const edge of removed) {
                prunedEdgeIds.add(edge.id);
              }
              nextEdges = prev.edges.filter((e) => e.targetId !== id);
            }
          }

          return {
            ...prev,
            nodes: nextNodes,
            edges: nextEdges,
          };
        },
        options
      );
      if (prunedEdgeIds.size > 0) {
        setSelectedEdgeId((prev) => (prev && prunedEdgeIds.has(prev) ? null : prev));
      }
    },
    [applyGraphMutation]
  );

  const selectImageGroupIndex = useCallback(
    (nodeId: string, nextIndex: number, options?: MutationOptions) => {
      applyGraphMutation(
        options?.historyLabel ?? '切换组内图片',
        (prev) => ({
          ...prev,
          nodes: prev.nodes.map((n) => {
            if (n.id !== nodeId || n.type !== 'image') return n;
            const group = n.data.imageGroup;
            if (!group || group.length <= 1) return n;
            return {
              ...n,
              data: applyActiveImageIndex(n.data, nextIndex),
            };
          }),
        }),
        { recordHistory: false, ...options }
      );
    },
    [applyGraphMutation]
  );

  const splitImageGroupItem = useCallback(
    (nodeId: string, itemIndex: number): string | null => {
      const curr = stateRef.current;
      const sourceNode = curr.nodes.find((n) => n.id === nodeId);
      if (!sourceNode || sourceNode.type !== 'image') return null;
      const syncedData = syncActiveImageIntoGroup(sourceNode.data);
      const group = syncedData.imageGroup;
      if (!group || group.length <= 1) return null;
      const safeIndex = Math.max(0, Math.min(group.length - 1, itemIndex));
      const item = group[safeIndex];
      const newId = `node-image-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const offsetX = Math.round(snapToGridValue(sourceNode.x + safeIndex * (sourceNode.width + 16), snapToGrid));
      const offsetY = Math.round(snapToGridValue(sourceNode.y + sourceNode.height + 56, snapToGrid));

      const splitNode: CanvasNode = {
        id: newId,
        type: 'image',
        title: `${sourceNode.title} #${safeIndex + 1}`,
        parentId: sourceNode.parentId,
        x: offsetX,
        y: offsetY,
        width: sourceNode.width,
        height: sourceNode.height,
        status: 'ready',
        data: {
          mediaSource: 'generated',
          model: sourceNode.data.model,
          aspectRatio: sourceNode.data.aspectRatio,
          resolution: sourceNode.data.resolution,
          quantity: 1,
          promptText: sourceNode.data.promptText,
          promptTokens: sourceNode.data.promptTokens,
          imageUrl: item.imageUrl,
          imageAssetId: item.imageAssetId,
          naturalWidth: item.naturalWidth,
          naturalHeight: item.naturalHeight,
          imageEdits: item.imageEdits
            ? { ...item.imageEdits }
            : { filter: 'none', rotation: 0, flipH: false, flipV: false },
          originalImageUrl: item.originalImageUrl,
          originalImageAssetId: item.originalImageAssetId,
          originalNaturalWidth: item.originalNaturalWidth,
          originalNaturalHeight: item.originalNaturalHeight,
          imageGroup: undefined,
          activeImageIndex: undefined,
        },
      };

      applyGraphMutation('拆出独立图片节点', (prev) => ({
        ...prev,
        nodes: [...prev.nodes, splitNode],
      }));
      return newId;
    },
    [applyGraphMutation, snapToGrid]
  );

  const unpackImageGroup = useCallback(
    (nodeId: string): string[] => {
      const curr = stateRef.current;
      const sourceNode = curr.nodes.find((n) => n.id === nodeId);
      if (!sourceNode || sourceNode.type !== 'image') return [];
      const syncedData = syncActiveImageIntoGroup(sourceNode.data);
      const group = syncedData.imageGroup;
      if (!group || group.length <= 1) return [];

      const gap = 16;
      const stamp = Date.now();
      const createdIds: string[] = [sourceNode.id];
      const extraNodes: CanvasNode[] = [];

      group.forEach((item, idx) => {
        if (idx === 0) return;
        const newId = `node-image-${stamp}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
        createdIds.push(newId);
        extraNodes.push({
          id: newId,
          type: 'image',
          title: `${sourceNode.title} #${idx + 1}`,
          parentId: sourceNode.parentId,
          x: Math.round(sourceNode.x + idx * (sourceNode.width + gap)),
          y: sourceNode.y,
          width: sourceNode.width,
          height: sourceNode.height,
          status: 'ready',
          data: {
            mediaSource: 'generated',
            model: sourceNode.data.model,
            aspectRatio: sourceNode.data.aspectRatio,
            resolution: sourceNode.data.resolution,
            quantity: 1,
            promptText: sourceNode.data.promptText,
            promptTokens: sourceNode.data.promptTokens,
            imageUrl: item.imageUrl,
            imageAssetId: item.imageAssetId,
            naturalWidth: item.naturalWidth,
            naturalHeight: item.naturalHeight,
            imageEdits: item.imageEdits
              ? { ...item.imageEdits }
              : { filter: 'none', rotation: 0, flipH: false, flipV: false },
            originalImageUrl: item.originalImageUrl,
            originalImageAssetId: item.originalImageAssetId,
            originalNaturalWidth: item.originalNaturalWidth,
            originalNaturalHeight: item.originalNaturalHeight,
            imageGroup: undefined,
            activeImageIndex: undefined,
          },
        });
      });

      const firstItem = group[0];
      applyGraphMutation('拆分为独立图片节点', (prev) => ({
        ...prev,
        nodes: [
          ...prev.nodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  title: `${sourceNode.title} #1`,
                  data: {
                    ...syncedData,
                    quantity: 1,
                    imageUrl: firstItem.imageUrl,
                    imageAssetId: firstItem.imageAssetId,
                    naturalWidth: firstItem.naturalWidth,
                    naturalHeight: firstItem.naturalHeight,
                    imageEdits: firstItem.imageEdits
                      ? { ...firstItem.imageEdits }
                      : { filter: 'none' as const, rotation: 0, flipH: false, flipV: false },
                    originalImageUrl: firstItem.originalImageUrl,
                    originalImageAssetId: firstItem.originalImageAssetId,
                    originalNaturalWidth: firstItem.originalNaturalWidth,
                    originalNaturalHeight: firstItem.originalNaturalHeight,
                    imageGroup: undefined,
                    activeImageIndex: undefined,
                  },
                }
              : n
          ),
          ...extraNodes,
        ],
      }));

      setSelectedNodeIds(createdIds);
      setSelectedEdgeId(null);
      return createdIds;
    },
    [applyGraphMutation, setSelectedNodeIds]
  );

  const selectVideoGroupIndex = useCallback(
    (nodeId: string, nextIndex: number, options?: MutationOptions) => {
      applyGraphMutation(
        options?.historyLabel ?? '切换组内视频',
        (prev) => ({
          ...prev,
          nodes: prev.nodes.map((n) => {
            if (n.id !== nodeId || n.type !== 'video') return n;
            const group = n.data.videoGroup;
            if (!group || group.length <= 1) return n;
            return {
              ...n,
              data: applyActiveVideoIndex(n.data, nextIndex),
            };
          }),
        }),
        { recordHistory: false, ...options }
      );
    },
    [applyGraphMutation]
  );

  const splitVideoGroupItem = useCallback(
    (nodeId: string, itemIndex: number): string | null => {
      const curr = stateRef.current;
      const sourceNode = curr.nodes.find((n) => n.id === nodeId);
      if (!sourceNode || sourceNode.type !== 'video') return null;
      const syncedData = syncActiveVideoIntoGroup(sourceNode.data);
      const group = syncedData.videoGroup;
      if (!group || group.length <= 1) return null;
      const safeIndex = Math.max(0, Math.min(group.length - 1, itemIndex));
      const item = group[safeIndex];
      const newId = `node-video-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const offsetX = Math.round(snapToGridValue(sourceNode.x + safeIndex * (sourceNode.width + 16), snapToGrid));
      const offsetY = Math.round(snapToGridValue(sourceNode.y + sourceNode.height + 56, snapToGrid));

      const splitNode: CanvasNode = {
        id: newId,
        type: 'video',
        title: `${sourceNode.title} #${safeIndex + 1}`,
        parentId: sourceNode.parentId,
        x: offsetX,
        y: offsetY,
        width: sourceNode.width,
        height: sourceNode.height,
        status: 'ready',
        data: {
          mediaSource: 'generated',
          model: sourceNode.data.model,
          aspectRatio: sourceNode.data.aspectRatio,
          resolution: sourceNode.data.resolution,
          quantity: 1,
          promptText: sourceNode.data.promptText,
          promptTokens: sourceNode.data.promptTokens,
          videoUrl: item.videoUrl,
          videoAssetId: item.videoAssetId,
          videoPosterUrl: item.videoPosterUrl,
          isSimulatedVideo: item.isSimulatedVideo ?? true,
          videoTitle: item.videoTitle,
          videoPromptSummary: item.videoPromptSummary,
          naturalWidth: item.naturalWidth,
          naturalHeight: item.naturalHeight,
          videoGroup: undefined,
          activeVideoIndex: undefined,
        },
      };

      applyGraphMutation('拆出独立视频节点', (prev) => ({
        ...prev,
        nodes: [...prev.nodes, splitNode],
      }));
      return newId;
    },
    [applyGraphMutation, snapToGrid]
  );

  const unpackVideoGroup = useCallback(
    (nodeId: string): string[] => {
      const curr = stateRef.current;
      const sourceNode = curr.nodes.find((n) => n.id === nodeId);
      if (!sourceNode || sourceNode.type !== 'video') return [];
      const syncedData = syncActiveVideoIntoGroup(sourceNode.data);
      const group = syncedData.videoGroup;
      if (!group || group.length <= 1) return [];

      const gap = 16;
      const stamp = Date.now();
      const createdIds: string[] = [sourceNode.id];
      const extraNodes: CanvasNode[] = [];

      group.forEach((item, idx) => {
        if (idx === 0) return;
        const newId = `node-video-${stamp}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
        createdIds.push(newId);
        extraNodes.push({
          id: newId,
          type: 'video',
          title: `${sourceNode.title} #${idx + 1}`,
          parentId: sourceNode.parentId,
          x: Math.round(sourceNode.x + idx * (sourceNode.width + gap)),
          y: sourceNode.y,
          width: sourceNode.width,
          height: sourceNode.height,
          status: 'ready',
          data: {
            mediaSource: 'generated',
            model: sourceNode.data.model,
            aspectRatio: sourceNode.data.aspectRatio,
            resolution: sourceNode.data.resolution,
            quantity: 1,
            promptText: sourceNode.data.promptText,
            promptTokens: sourceNode.data.promptTokens,
            videoUrl: item.videoUrl,
            videoAssetId: item.videoAssetId,
            videoPosterUrl: item.videoPosterUrl,
            isSimulatedVideo: item.isSimulatedVideo ?? true,
            videoTitle: item.videoTitle,
            videoPromptSummary: item.videoPromptSummary,
            naturalWidth: item.naturalWidth,
            naturalHeight: item.naturalHeight,
            videoGroup: undefined,
            activeVideoIndex: undefined,
          },
        });
      });

      const firstItem = group[0];
      applyGraphMutation('拆分为独立视频节点', (prev) => ({
        ...prev,
        nodes: [
          ...prev.nodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  title: `${sourceNode.title} #1`,
                  data: {
                    ...syncedData,
                    quantity: 1,
                    videoUrl: firstItem.videoUrl,
                    videoAssetId: firstItem.videoAssetId,
                    videoPosterUrl: firstItem.videoPosterUrl,
                    isSimulatedVideo: firstItem.isSimulatedVideo ?? true,
                    videoTitle: firstItem.videoTitle,
                    videoPromptSummary: firstItem.videoPromptSummary,
                    naturalWidth: firstItem.naturalWidth,
                    naturalHeight: firstItem.naturalHeight,
                    videoGroup: undefined,
                    activeVideoIndex: undefined,
                  },
                }
              : n
          ),
          ...extraNodes,
        ],
      }));

      setSelectedNodeIds(createdIds);
      setSelectedEdgeId(null);
      return createdIds;
    },
    [applyGraphMutation, setSelectedNodeIds]
  );

  const moveNodeByDelta = useCallback(
    (id: string, movementX: number, movementY: number, options?: MutationOptions) => {
      applyGraphMutation(
        '移动节点',
        (prev) => ({
          ...prev,
          nodes: prev.nodes.map((n) =>
            n.id === id
              ? {
                  ...n,
                  x: n.x + movementX / viewport.k,
                  y: n.y + movementY / viewport.k,
                }
              : n
          ),
        }),
        options
      );
    },
    [viewport.k, applyGraphMutation]
  );

  const setNodePosition = useCallback(
    (id: string, x: number, y: number, options?: MutationOptions) => {
      applyGraphMutation(
        '移动节点',
        (prev) => ({
          ...prev,
          nodes: prev.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
        }),
        options
      );
    },
    [applyGraphMutation]
  );

  const setNodesPositions = useCallback(
    (updates: Record<string, { x: number; y: number }>, options?: MutationOptions) => {
      applyGraphMutation(
        '移动节点',
        (prev) => ({
          ...prev,
          nodes: prev.nodes.map((n) => {
            const nextPos = updates[n.id];
            return nextPos ? { ...n, x: nextPos.x, y: nextPos.y } : n;
          }),
        }),
        options
      );
    },
    [applyGraphMutation]
  );

  const setNodeBounds = useCallback(
    (
      id: string,
      bounds: { x: number; y: number; width: number; height: number },
      options?: MutationOptions
    ) => {
      applyGraphMutation(
        options?.historyLabel ?? '调整分组大小',
        (prev) => ({
          ...prev,
          nodes: prev.nodes.map((n) => {
            if (n.id !== id) return n;
            return {
              ...n,
              x: bounds.x,
              y: bounds.y,
              width: bounds.width,
              height: bounds.height,
              data:
                n.type === 'container'
                  ? {
                      ...n.data,
                      expandedSize: { width: bounds.width, height: bounds.height },
                    }
                  : n.data,
            };
          }),
        }),
        options
      );
    },
    [applyGraphMutation]
  );

  const deleteNode = useCallback(
    (id: string) => {
      applyGraphMutation('删除节点', (prev) => {
        const descendants = collectDescendantIds(prev.nodes, [id]);
        const removeSet = new Set([id, ...descendants]);
        return {
          ...prev,
          nodes: prev.nodes.filter((n) => !removeSet.has(n.id)),
          // Cascade edge removal when node (or container + descendants) is deleted
          edges: prev.edges.filter((e) => !removeSet.has(e.sourceId) && !removeSet.has(e.targetId)),
        };
      });
      setSelectedNodeIds((prev) => prev.filter((item) => item !== id));
    },
    [applyGraphMutation]
  );

  const deleteNodes = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const curr = stateRef.current;
      const descendants = collectDescendantIds(curr.nodes, ids);
      const idSet = new Set([...ids, ...descendants]);
      applyGraphMutation(ids.length > 1 ? '批量删除节点' : '删除节点', (prev) => ({
        ...prev,
        nodes: prev.nodes.filter((n) => !idSet.has(n.id)),
        // Cascade edge removal when nodes are deleted
        edges: prev.edges.filter((e) => !idSet.has(e.sourceId) && !idSet.has(e.targetId)),
      }));
      setSelectedNodeIds((prev) => prev.filter((item) => !idSet.has(item)));
    },
    [applyGraphMutation]
  );

  const duplicateNodes = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const curr = stateRef.current;
      const descendants = collectDescendantIds(curr.nodes, ids);
      const fullSet = new Set([...ids, ...descendants]);
      const targets = curr.nodes.filter((n) => fullSet.has(n.id));
      if (targets.length === 0) return;

      const stamp = Date.now();
      const idMap = new Map<string, string>();
      targets.forEach((target, idx) => {
        const newId = `node-dup-${stamp}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
        idMap.set(target.id, newId);
      });

      const copies: CanvasNode[] = targets.map((target) => {
        const newId = idMap.get(target.id)!;
        const mappedParent =
          target.parentId && idMap.has(target.parentId)
            ? idMap.get(target.parentId)
            : target.parentId;
        const isRootTarget = ids.includes(target.id) && !descendants.has(target.id);
        return {
          ...target,
          id: newId,
          parentId: mappedParent,
          title: isRootTarget ? `${target.title} 副本` : target.title,
          x: snapToGridValue(target.x + 48, snapToGrid),
          y: snapToGridValue(target.y + 48, snapToGrid),
          data: { ...target.data },
        };
      });

      const edgeCopies: CanvasEdge[] = [];
      for (const e of curr.edges) {
        const mappedSource = idMap.get(e.sourceId);
        const mappedTarget = idMap.get(e.targetId);
        if (mappedSource && mappedTarget) {
          edgeCopies.push({
            id: `edge-${mappedSource}-${mappedTarget}-${stamp}`,
            sourceId: mappedSource,
            targetId: mappedTarget,
          });
        }
      }

      applyGraphMutation(ids.length > 1 ? '批量复制节点' : '复制节点', (prev) => ({
        ...prev,
        nodes: [...prev.nodes, ...copies],
        edges: edgeCopies.length > 0 ? [...prev.edges, ...edgeCopies] : prev.edges,
      }));
      const rootCopyIds = ids
        .map((id) => idMap.get(id))
        .filter((id): id is string => Boolean(id));
      setSelectedNodeIds(rootCopyIds.length > 0 ? rootCopyIds : copies.map((c) => c.id));
      setSelectedEdgeId(null);
    },
    [snapToGrid, applyGraphMutation]
  );

  const duplicateNode = useCallback(
    (id: string) => {
      duplicateNodes([id]);
    },
    [duplicateNodes]
  );

  // Group / Container operations
  const createGroupFromSelection = useCallback(
    (ids: string[]): CanvasNode | null => {
      const curr = stateRef.current;
      const selectedSet = new Set(ids);
      if (selectedSet.size < 2) return null;

      // Filter to top-most selected nodes (skip nodes whose ancestor is already selected)
      const nodeMap = new Map(curr.nodes.map((n) => [n.id, n]));
      const hasSelectedAncestor = (node: CanvasNode): boolean => {
        let pId = node.parentId;
        const seen = new Set<string>();
        while (pId && !seen.has(pId)) {
          if (selectedSet.has(pId)) return true;
          seen.add(pId);
          pId = nodeMap.get(pId)?.parentId;
        }
        return false;
      };

      const targets = curr.nodes.filter((n) => selectedSet.has(n.id) && !hasSelectedAncestor(n));
      if (targets.length === 0) return null;

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      for (const n of targets) {
        minX = Math.min(minX, n.x);
        minY = Math.min(
          minY,
          n.type === 'container' || n.type === 'annotation' ? n.y : n.y - 28
        );
        maxX = Math.max(maxX, n.x + n.width);
        maxY = Math.max(maxY, n.y + n.height);
      }

      const padX = 28;
      const padTop = 56;
      const padBottom = 28;
      const cx = Math.round(snapToGridValue(minX - padX, snapToGrid));
      const cy = Math.round(snapToGridValue(minY - padTop, snapToGrid));
      const cw = Math.max(320, Math.round(maxX + padX - cx));
      const ch = Math.max(220, Math.round(maxY + padBottom - cy));

      // Inherit common parentId only if all targets share the exact same parent container
      const firstParentId = targets[0].parentId;
      const commonParentId = targets.every((t) => t.parentId === firstParentId)
        ? firstParentId
        : undefined;

      const groupCount = curr.nodes.filter((n) => n.type === 'container').length + 1;
      const containerId = `node-container-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const containerNode: CanvasNode = {
        id: containerId,
        type: 'container',
        title: `分组 ${groupCount}`,
        parentId: commonParentId,
        x: cx,
        y: cy,
        width: cw,
        height: ch,
        status: 'ready',
        data: {
          collapsed: false,
          expandedSize: { width: cw, height: ch },
        },
      };

      const targetIdSet = new Set(targets.map((t) => t.id));
      applyGraphMutation('创建分组', (prev) => ({
        ...prev,
        nodes: [
          containerNode,
          ...prev.nodes.map((n) => (targetIdSet.has(n.id) ? { ...n, parentId: containerId } : n)),
        ],
      }));

      setSelectedNodeId(containerId);
      setSelectedEdgeId(null);
      return containerNode;
    },
    [snapToGrid, applyGraphMutation, setSelectedNodeId]
  );

  const toggleGroupCollapse = useCallback(
    (containerId: string) => {
      const target = stateRef.current.nodes.find((n) => n.id === containerId);
      if (!target || target.type !== 'container') return;

      const willCollapse = !target.data.collapsed;
      applyGraphMutation(willCollapse ? '折叠分组' : '展开分组', (prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => {
          if (n.id !== containerId) return n;
          if (willCollapse) {
            return {
              ...n,
              width: 280,
              height: 96,
              data: {
                ...n.data,
                collapsed: true,
                expandedSize: { width: n.width, height: n.height },
              },
            };
          }
          const restored = n.data.expandedSize ?? { width: 480, height: 360 };
          return {
            ...n,
            width: restored.width,
            height: restored.height,
            data: {
              ...n.data,
              collapsed: false,
            },
          };
        }),
      }));

      if (willCollapse) {
        setSelectedNodeId(containerId);
      }
    },
    [applyGraphMutation, setSelectedNodeId]
  );

  const ungroupContainer = useCallback(
    (containerId: string) => {
      const curr = stateRef.current;
      const container = curr.nodes.find((n) => n.id === containerId);
      if (!container || container.type !== 'container') return;

      const directChildIds = curr.nodes
        .filter((n) => n.parentId === containerId)
        .map((n) => n.id);

      applyGraphMutation('解散分组', (prev) => ({
        ...prev,
        nodes: prev.nodes
          .filter((n) => n.id !== containerId)
          .map((n) =>
            n.parentId === containerId ? { ...n, parentId: container.parentId } : n
          ),
      }));

      setSelectedNodeIds(directChildIds);
      setSelectedEdgeId(null);
    },
    [applyGraphMutation]
  );

  const reconcileContainerMembership = useCallback(
    (
      movedIds: string[],
      options?: MutationOptions
    ): { attachedTitles: string[]; detachedCount: number } => {
      const result = { attachedTitles: [] as string[], detachedCount: 0 };
      if (movedIds.length === 0) return result;

      applyGraphMutation(
        options?.historyLabel ?? '更新分组归属',
        (prev) => {
          const movedSet = new Set(movedIds);
          const nodeMap = new Map(prev.nodes.map((n) => [n.id, n]));

          // Only evaluate top-most moved nodes; descendants moving with a container keep their parentId
          const hasMovedAncestor = (node: CanvasNode): boolean => {
            let pId = node.parentId;
            const seen = new Set<string>();
            while (pId && !seen.has(pId)) {
              if (movedSet.has(pId)) return true;
              seen.add(pId);
              pId = nodeMap.get(pId)?.parentId;
            }
            return false;
          };

          const topMostIds = new Set(
            prev.nodes
              .filter((n) => movedSet.has(n.id) && !hasMovedAncestor(n))
              .map((n) => n.id)
          );
          if (topMostIds.size === 0) return prev;

          let changed = false;
          const nextNodes = prev.nodes.map((n) => {
            if (!topMostIds.has(n.id)) return n;

            const selfAndDescendants = collectDescendantIds(prev.nodes, [n.id]);
            selfAndDescendants.add(n.id);
            const targetContainer = findDropTargetContainer(prev.nodes, n, selfAndDescendants);
            const nextParentId = targetContainer?.id;

            if (n.parentId === nextParentId) return n;
            changed = true;

            if (nextParentId && targetContainer) {
              if (!result.attachedTitles.includes(targetContainer.title)) {
                result.attachedTitles.push(targetContainer.title);
              }
            } else if (n.parentId) {
              result.detachedCount += 1;
            }

            return { ...n, parentId: nextParentId };
          });

          return changed ? { ...prev, nodes: nextNodes } : prev;
        },
        options
      );

      return result;
    },
    [applyGraphMutation]
  );

  const alignNodes = useCallback(
    (ids: string[], alignment: NodeAlignment): string | null => {
      const curr = stateRef.current;
      const selectedSet = new Set(ids);
      if (selectedSet.size < 2) return null;

      const nodeMap = new Map(curr.nodes.map((n) => [n.id, n]));
      const hasSelectedAncestor = (node: CanvasNode): boolean => {
        let pId = node.parentId;
        const seen = new Set<string>();
        while (pId && !seen.has(pId)) {
          if (selectedSet.has(pId)) return true;
          seen.add(pId);
          pId = nodeMap.get(pId)?.parentId;
        }
        return false;
      };

      const targets = curr.nodes.filter((n) => selectedSet.has(n.id) && !hasSelectedAncestor(n));
      if (targets.length < 2) return null;

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;

      for (const n of targets) {
        minX = Math.min(minX, n.x);
        maxX = Math.max(maxX, n.x + n.width);
        minY = Math.min(minY, n.y);
        maxY = Math.max(maxY, n.y + n.height);
      }

      const centerX = (minX + maxX) / 2;
      const centerY = (minY + maxY) / 2;

      const deltaById = new Map<string, { dx: number; dy: number }>();

      for (const t of targets) {
        let dx = 0;
        let dy = 0;
        switch (alignment) {
          case 'left':
            dx = Math.round(minX - t.x);
            break;
          case 'center':
            dx = Math.round(centerX - t.width / 2 - t.x);
            break;
          case 'right':
            dx = Math.round(maxX - t.width - t.x);
            break;
          case 'top':
            dy = Math.round(minY - t.y);
            break;
          case 'middle':
            dy = Math.round(centerY - t.height / 2 - t.y);
            break;
          case 'bottom':
            dy = Math.round(maxY - t.height - t.y);
            break;
        }
        if (dx !== 0 || dy !== 0) {
          deltaById.set(t.id, { dx, dy });
          if (t.type === 'container') {
            const descendants = collectDescendantIds(curr.nodes, [t.id]);
            descendants.forEach((descId) => {
              deltaById.set(descId, { dx, dy });
            });
          }
        }
      }

      if (deltaById.size === 0) return null;

      const labelMap: Record<NodeAlignment, string> = {
        left: '左对齐',
        center: '水平居中',
        right: '右对齐',
        top: '顶对齐',
        middle: '垂直居中',
        bottom: '底对齐',
      };
      const label = labelMap[alignment];

      applyGraphMutation(label, (prev) => {
        const movedNodes = prev.nodes.map((n) => {
          const delta = deltaById.get(n.id);
          return delta ? { ...n, x: n.x + delta.dx, y: n.y + delta.dy } : n;
        });

        return { ...prev, nodes: movedNodes };
      });

      return label;
    },
    [applyGraphMutation]
  );

  // Edge operations
  const connectEdge = useCallback(
    (sourceId: string, targetId: string): boolean => {
      if (!sourceId || !targetId || sourceId === targetId) return false;
      const curr = stateRef.current;
      const source = curr.nodes.find((n) => n.id === sourceId);
      const target = curr.nodes.find((n) => n.id === targetId);
      if (!source || !target || !canCanvasNodesConnect(source, target)) {
        return false;
      }
      applyGraphMutation('创建连线', (prev) => {
        const prevSource = prev.nodes.find((n) => n.id === sourceId);
        const prevTarget = prev.nodes.find((n) => n.id === targetId);
        if (!prevSource || !prevTarget || !canCanvasNodesConnect(prevSource, prevTarget)) {
          return prev;
        }
        const exists = prev.edges.some((e) => e.sourceId === sourceId && e.targetId === targetId);
        if (exists) return prev;
        return {
          ...prev,
          edges: [
            ...prev.edges,
            {
              id: `edge-${sourceId}-${targetId}-${Date.now()}`,
              sourceId,
              targetId,
            },
          ],
        };
      });
      return true;
    },
    [applyGraphMutation]
  );

  const cutEdge = useCallback(
    (edgeId: string) => {
      applyGraphMutation('断开连线', (prev) => ({
        ...prev,
        edges: prev.edges.filter((e) => e.id !== edgeId),
      }));
      setSelectedEdgeId((prev) => (prev === edgeId ? null : prev));
    },
    [applyGraphMutation]
  );

  // Tag Catalog & Visibility Filtering Operations
  const createOrUpdateTag = useCallback(
    (rawName: string, color: TagColorId): CanvasTag | null => {
      const name = rawName.trim();
      if (!name) return null;
      let createdOrUpdated: CanvasTag | null = null;
      applyGraphMutation('配置标签', (prev) => {
        const existing = prev.tagCatalog.find((t) => t.name === name);
        if (existing) {
          if (existing.color === color) {
            createdOrUpdated = existing;
            return prev;
          }
          createdOrUpdated = { ...existing, color };
          return {
            ...prev,
            tagCatalog: prev.tagCatalog.map((t) =>
              t.name === name ? { ...t, color } : t
            ),
          };
        }
        const nextTag: CanvasTag = {
          id: `tag-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          name,
          color,
        };
        createdOrUpdated = nextTag;
        return {
          ...prev,
          tagCatalog: [...prev.tagCatalog, nextTag],
        };
      });
      return createdOrUpdated;
    },
    [applyGraphMutation]
  );

  const updateTagColor = useCallback(
    (tagName: string, color: TagColorId) => {
      applyGraphMutation('更改标签颜色', (prev) => {
        const existing = prev.tagCatalog.find((t) => t.name === tagName);
        if (!existing) {
          return {
            ...prev,
            tagCatalog: [
              ...prev.tagCatalog,
              { id: `tag-${Date.now()}`, name: tagName, color },
            ],
          };
        }
        if (existing.color === color) return prev;
        return {
          ...prev,
          tagCatalog: prev.tagCatalog.map((t) =>
            t.name === tagName ? { ...t, color } : t
          ),
        };
      });
    },
    [applyGraphMutation]
  );

  const deleteTagFromCatalog = useCallback(
    (tagName: string) => {
      applyGraphMutation('删除标签', (prev) => ({
        ...prev,
        tagCatalog: prev.tagCatalog.filter((t) => t.name !== tagName),
        nodes: prev.nodes.map((n) => {
          if (!n.data.tags?.includes(tagName)) return n;
          return {
            ...n,
            data: {
              ...n.data,
              tags: n.data.tags.filter((t) => t !== tagName),
            },
          };
        }),
      }));
      setActiveTagFilters((prev) => prev.filter((t) => t !== tagName));
    },
    [applyGraphMutation]
  );

  const toggleNodeTag = useCallback(
    (nodeId: string, rawTagName: string, preferredColor?: TagColorId) => {
      const tagName = rawTagName.trim();
      if (!tagName) return;
      applyGraphMutation('更新节点标签', (prev) => {
        const target = prev.nodes.find((n) => n.id === nodeId);
        if (!target) return prev;
        const currentTags = target.data.tags ?? [];
        const hasTag = currentTags.includes(tagName);
        const nextTags = hasTag
          ? currentTags.filter((t) => t !== tagName)
          : [...currentTags, tagName];

        let nextCatalog = prev.tagCatalog;
        if (!hasTag && !prev.tagCatalog.some((t) => t.name === tagName)) {
          const fallbackColor =
            preferredColor ??
            TAG_COLOR_ORDER[prev.tagCatalog.length % TAG_COLOR_ORDER.length];
          nextCatalog = [
            ...prev.tagCatalog,
            {
              id: `tag-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              name: tagName,
              color: fallbackColor,
            },
          ];
        }

        return {
          ...prev,
          tagCatalog: nextCatalog,
          nodes: prev.nodes.map((n) =>
            n.id === nodeId
              ? { ...n, data: { ...n.data, tags: nextTags } }
              : n
          ),
        };
      });
    },
    [applyGraphMutation]
  );

  const assignTagToNodes = useCallback(
    (nodeIds: string[], rawTagName: string, preferredColor?: TagColorId): number => {
      const tagName = rawTagName.trim();
      if (!tagName || nodeIds.length === 0) return 0;
      let updatedCount = 0;
      const targetSet = new Set(nodeIds);
      applyGraphMutation('批量添加标签', (prev) => {
        let nextCatalog = prev.tagCatalog;
        if (!prev.tagCatalog.some((t) => t.name === tagName)) {
          const fallbackColor =
            preferredColor ??
            TAG_COLOR_ORDER[prev.tagCatalog.length % TAG_COLOR_ORDER.length];
          nextCatalog = [
            ...prev.tagCatalog,
            {
              id: `tag-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              name: tagName,
              color: fallbackColor,
            },
          ];
        }
        const nextNodes = prev.nodes.map((n) => {
          if (!targetSet.has(n.id)) return n;
          const currTags = n.data.tags ?? [];
          if (currTags.includes(tagName)) return n;
          updatedCount += 1;
          return {
            ...n,
            data: { ...n.data, tags: [...currTags, tagName] },
          };
        });
        if (updatedCount === 0 && nextCatalog === prev.tagCatalog) return prev;
        return {
          ...prev,
          tagCatalog: nextCatalog,
          nodes: nextNodes,
        };
      });
      return updatedCount;
    },
    [applyGraphMutation]
  );

  const toggleTagFilter = useCallback((tagName: string) => {
    setActiveTagFilters((prev) =>
      prev.includes(tagName) ? prev.filter((t) => t !== tagName) : [...prev, tagName]
    );
  }, []);

  const clearTagFilters = useCallback(() => {
    setActiveTagFilters([]);
  }, []);

  // Trigger simulated AI generation on a node (persists promptTokens + promptText and records single atomic history command)
  const generateForNode = useCallback(
    (nodeId: string, promptText: string, promptTokens?: PromptToken[]) => {
      const curr = stateRef.current;
      const beforeNode = curr.nodes.find((n) => n.id === nodeId);
      if (!beforeNode) return;

      const savedPromptTokens = promptTokens ?? beforeNode.data.promptTokens ?? [];
      const epoch = generationEpochRef.current;
      const upstreamIds = curr.edges.filter((e) => e.targetId === nodeId).map((e) => e.sourceId);
      const referencedNodes = curr.nodes.filter((n) => upstreamIds.includes(n.id));

      // Enter generating skeleton state transiently while preserving prompt draft
      applyGraphMutation(
        '生成中',
        (prev) => ({
          ...prev,
          nodes: prev.nodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  status: 'generating',
                  data: {
                    ...n.data,
                    promptText,
                    promptTokens: savedPromptTokens,
                  },
                }
              : n
          ),
        }),
        { recordHistory: false }
      );

      window.setTimeout(() => {
        if (generationEpochRef.current !== epoch) return;
        const latest = stateRef.current;
        if (!latest.nodes.some((n) => n.id === nodeId)) return;

        // Build localized pre-generation graph so concurrent edits to other nodes aren't reverted
        const localizedBefore: CanvasGraphState = {
          nodes: latest.nodes.map((n) => (n.id === nodeId ? beforeNode : n)),
          edges: latest.edges,
          tagCatalog: latest.tagCatalog,
        };

        const patch = simulateNodeGeneration(beforeNode, promptText, referencedNodes);
        const afterNodes = latest.nodes.map((n) => {
          if (n.id !== nodeId) return n;
          const nextWidth = patch.width ?? n.width;
          const nextHeight = patch.height ?? n.height;
          return {
            ...n,
            ...patch,
            x: Math.round(n.x + (n.width - nextWidth) / 2),
            y: Math.round(n.y + (n.height - nextHeight) / 2),
            width: nextWidth,
            height: nextHeight,
            data: {
              ...n.data,
              ...(patch.data ?? {}),
              mediaSource: 'generated' as const,
              promptText,
              promptTokens: savedPromptTokens,
            },
          };
        });
        const localizedAfter: CanvasGraphState = {
          nodes: afterNodes,
          edges: latest.edges,
          tagCatalog: latest.tagCatalog,
        };

        stateRef.current = localizedAfter;
        setNodes(localizedAfter.nodes);
        setEdges(localizedAfter.edges);
        setTagCatalog(localizedAfter.tagCatalog);
        pushCommand('AI 生成内容', localizedBefore, localizedAfter);
      }, 1150);
    },
    [applyGraphMutation, pushCommand]
  );

  // Reset & JSON import/export
  const resetToDefault = useCallback(
    (_containerWidth?: number, _containerHeight?: number) => {
      generationEpochRef.current += 1;
      applyGraphMutation('清空画布', () => ({
        nodes: DEFAULT_SHOWCASE_NODES,
        edges: DEFAULT_SHOWCASE_EDGES,
        tagCatalog: DEFAULT_TAG_CATALOG,
      }));
      setActiveTagFilters([]);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setViewport({ x: 0, y: 0, k: 1.0 });
    },
    [applyGraphMutation, setSelectedNodeId]
  );

  const exportJson = useCallback(() => {
    const snapshot: PersistedCanvasSnapshot = {
      version: 1,
      viewport,
      nodes,
      edges,
      tagCatalog,
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `infinite-canvas-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [viewport, nodes, edges, tagCatalog]);

  const importJson = useCallback(
    (jsonText: string): boolean => {
      try {
        const parsed = JSON.parse(jsonText) as PersistedCanvasSnapshot;
        if (
          parsed &&
          Array.isArray(parsed.nodes) &&
          Array.isArray(parsed.edges) &&
          parsed.viewport &&
          typeof parsed.viewport.k === 'number'
        ) {
          generationEpochRef.current += 1;
          const normalizedNodes = parsed.nodes.map((n) => normalizeNodeFixedShortEdge(n));
          const sanitizedEdges = sanitizeEdgesForNodes(normalizedNodes, parsed.edges);
          const hydratedCatalog = synthesizeTagCatalog(
            normalizedNodes,
            Array.isArray(parsed.tagCatalog) ? parsed.tagCatalog : undefined
          );
          applyGraphMutation('导入画布', () => ({
            nodes: normalizedNodes,
            edges: sanitizedEdges,
            tagCatalog: hydratedCatalog,
          }));
          setActiveTagFilters([]);
          setViewport({
            x: parsed.viewport.x,
            y: parsed.viewport.y,
            k: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, parsed.viewport.k)),
          });
          setSelectedNodeId(null);
          setSelectedEdgeId(null);
          return true;
        }
        return false;
      } catch {
        return false;
      }
    },
    [applyGraphMutation, setSelectedNodeId]
  );

  const selectedNodeId = selectedNodeIds.length === 1 ? selectedNodeIds[0] : null;

  const selectedNode = useMemo(
    () => (selectedNodeId ? nodes.find((n) => n.id === selectedNodeId) ?? null : null),
    [nodes, selectedNodeId]
  );

  return {
    viewport,
    nodes,
    edges,
    tagCatalog,
    activeTagFilters,
    tagFilterMode,
    selectedNodeId,
    selectedNodeIds,
    selectedNode,
    selectedEdgeId,
    snapToGrid,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    undoLabel: history.undoLabel,
    redoLabel: history.redoLabel,
    undo,
    redo,
    captureSnapshot,
    commitSnapshot,
    toggleSnapToGrid,
    setSelectedNodeId,
    setSelectedNodeIds,
    setSelectedEdgeId,
    screenToWorld,
    worldToScreen,
    panBy,
    setViewportPosition,
    setViewportState,
    zoomAtPoint,
    setZoomStep,
    fitToView,
    addNode,
    addUploadedReferencesForNode,
    updateNode,
    selectImageGroupIndex,
    splitImageGroupItem,
    unpackImageGroup,
    selectVideoGroupIndex,
    splitVideoGroupItem,
    unpackVideoGroup,
    moveNodeByDelta,
    setNodePosition,
    setNodesPositions,
    setNodeBounds,
    deleteNode,
    deleteNodes,
    duplicateNode,
    duplicateNodes,
    createGroupFromSelection,
    toggleGroupCollapse,
    ungroupContainer,
    reconcileContainerMembership,
    alignNodes,
    createOrUpdateTag,
    updateTagColor,
    deleteTagFromCatalog,
    toggleNodeTag,
    assignTagToNodes,
    toggleTagFilter,
    clearTagFilters,
    setTagFilterMode,
    connectEdge,
    cutEdge,
    generateForNode,
    resetToDefault,
    exportJson,
    importJson,
  };
}
