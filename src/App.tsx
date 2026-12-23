import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Frame, Tag, Trash2, Upload, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlignmentToolbar } from './components/AlignmentToolbar';
import { CanvasEdges } from './components/CanvasEdges';
import { CanvasGrid } from './components/CanvasGrid';
import { CanvasMiniMap } from './components/CanvasMiniMap';
import { CanvasNodeComponent, ContainerChildSummary } from './components/CanvasNode';
import { CanvasSidebar } from './components/CanvasSidebar';
import { CanvasToolMode, CanvasToolbar } from './components/CanvasToolbar';
import { ContextMenus } from './components/ContextMenus';
import { EmptyCanvasPrompt } from './components/EmptyCanvasPrompt';
import { GlobalTooltipLayer } from './components/GlobalTooltipLayer';
import { ImageEditBakeResult, ImageEditorModal } from './components/ImageEditorModal';
import { NodeFloatingToolbar } from './components/NodeFloatingToolbar';
import { PromptComposerDock } from './components/PromptComposerDock';
import { RichTextModal } from './components/RichTextModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { SmartGuidesOverlay } from './components/SmartGuidesOverlay';
import {
  canCanvasNodesConnect,
  getDimensionsForAspectRatio,
  getDimensionsForMediaSize,
  getNodeHorizontalWingOffset,
  isUploadedMediaNode,
  probeVideoDimensions,
  resolveNodeMediaSource,
} from './data/presets';
import {
  CanvasSummaryPayload,
  UploadedReferenceDraft,
  collectDescendantIds,
  findDropTargetContainer,
  getCombinedHiddenNodeIds,
  getTopmostCollapsedAncestor,
  snapToGridValue,
  useCanvasState,
} from './hooks/useCanvasState';
import { CanvasGraphState } from './hooks/useCommandHistory';
import {
  AspectRatioOption,
  ContextMenuState,
  DragConnectionState,
  NodeType,
  ResizeDirection,
} from './types/canvas';
import {
  CanvasRegistryState,
  DEFAULT_CANVAS_TITLE,
  createEmptyCanvasMeta,
  deleteCanvasSnapshotRaw,
  deriveCanvasTitle,
  loadCanvasSnapshotRaw,
  loadOrInitCanvasRegistry,
  saveCanvasRegistry,
} from './utils/canvasRegistry';
import {
  AlignmentGuideLine,
  SpacingGuide,
  computeSmartGuides,
} from './utils/smartGuides';
import { loadMediaObjectUrl, saveMediaBlob } from './utils/mediaStore';
import { downloadVideoNode } from './utils/videoDownload';

interface MarqueeBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

const NODE_DEFAULT_HALF_SIZE: Record<NodeType, { hw: number; hh: number }> = {
  image: { hw: 140, hh: 140 },
  video: { hw: 249, hh: 140 },
  text: { hw: 140, hh: 150 },
  annotation: { hw: 120, hh: 90 },
  container: { hw: 240, hh: 180 },
};

interface CanvasWorkspaceProps {
  canvasId: string;
  allCanvasIds: string[];
  onSummaryChange: (summary: CanvasSummaryPayload) => void;
}

function CanvasWorkspace({ canvasId, allCanvasIds, onSummaryChange }: CanvasWorkspaceProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerSize, setContainerSize] = useState({ width: 1440, height: 900 });

  const {
    viewport,
    nodes,
    edges,
    tagCatalog,
    activeTagFilters,
    tagFilterMode,
    selectedNodeIds,
    selectedNode,
    selectedEdgeId,
    snapToGrid,
    undo,
    redo,
    captureSnapshot,
    commitSnapshot,
    toggleSnapToGrid,
    setSelectedNodeId,
    setSelectedNodeIds,
    setSelectedEdgeId,
    screenToWorld,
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
  } = useCanvasState({
    canvasId,
    allCanvasIds,
    onSummaryChange,
  });

  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const textEditBeforeSnapshotRef = useRef<CanvasGraphState | null>(null);
  const inlineEditBeforeSnapshotRef = useRef<CanvasGraphState | null>(null);
  const quickAddCascadeRef = useRef(0);

  const [toolMode, setToolMode] = useState<CanvasToolMode>('select');
  const [showMiniMap, setShowMiniMap] = useState(true);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const fileDragCounterRef = useRef(0);

  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [isDraggingNode, setIsDraggingNode] = useState(false);
  const [resizingNodeId, setResizingNodeId] = useState<string | null>(null);
  const [dropTargetContainerId, setDropTargetContainerId] = useState<string | null>(null);
  const [activeSmartGuides, setActiveSmartGuides] = useState<{
    lines: AlignmentGuideLine[];
    spacings: SpacingGuide[];
  }>({ lines: [], spacings: [] });
  const [marqueeBox, setMarqueeBox] = useState<MarqueeBox | null>(null);
  const [dragConnection, setDragConnection] = useState<DragConnectionState | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  const [editingTextNodeId, setEditingTextNodeId] = useState<string | null>(null);
  const [editingImageNodeId, setEditingImageNodeId] = useState<string | null>(null);
  const prefersReducedMotion = useReducedMotion();
  const focusAnimRef = useRef<number>(0);

  const cancelFocusAnimation = useCallback(() => {
    if (focusAnimRef.current) {
      window.cancelAnimationFrame(focusAnimRef.current);
      focusAnimRef.current = 0;
    }
  }, []);

  useEffect(() => cancelFocusAnimation, [cancelFocusAnimation]);

  const focusNode = useCallback(
    (nodeId: string) => {
      const target = nodes.find((n) => n.id === nodeId);
      if (!target) return;
      cancelFocusAnimation();

      const isUploaded = isUploadedMediaNode(target);
      const topSafe = 112;
      const bottomSafe = isUploaded ? 84 : 168;
      const sideSafe = 96;
      const availW = Math.max(240, containerSize.width - sideSafe * 2);
      const availH = Math.max(200, containerSize.height - topSafe - bottomSafe);
      const rawK = Math.min(availW / Math.max(1, target.width), availH / Math.max(1, target.height));
      const targetK = Math.min(2.5, Math.max(0.1, rawK));
      const centerScreenX = containerSize.width / 2;
      const centerScreenY = topSafe + availH / 2;
      const targetX = centerScreenX - (target.x + target.width / 2) * targetK;
      const targetY = centerScreenY - (target.y + target.height / 2) * targetK;

      if (prefersReducedMotion) {
        setViewportState({ x: targetX, y: targetY, k: targetK });
        return;
      }

      const start = { ...viewportRef.current };
      const startTime = performance.now();
      const durationMs = 280;

      const step = (now: number) => {
        const t = Math.min(1, (now - startTime) / durationMs);
        const eased = 1 - Math.pow(1 - t, 3);
        setViewportState({
          x: start.x + (targetX - start.x) * eased,
          y: start.y + (targetY - start.y) * eased,
          k: start.k + (targetK - start.k) * eased,
        });
        if (t < 1) {
          focusAnimRef.current = window.requestAnimationFrame(step);
        } else {
          focusAnimRef.current = 0;
        }
      };

      focusAnimRef.current = window.requestAnimationFrame(step);
    },
    [nodes, containerSize.width, containerSize.height, prefersReducedMotion, cancelFocusAnimation, setViewportState]
  );
  const [playingVideoIds, setPlayingVideoIds] = useState<Set<string>>(() => new Set());
  const [downloadingVideoIds, setDownloadingVideoIds] = useState<Set<string>>(() => new Set());
  const downloadingVideoIdsRef = useRef<Set<string>>(new Set());
  const [expandedGroupNodeId, setExpandedGroupNodeId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const toggleVideoPlay = useCallback((nodeId: string) => {
    setPlayingVideoIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2200);
  }, []);

  const handleDownloadVideo = useCallback(
    async (nodeId: string) => {
      if (downloadingVideoIdsRef.current.has(nodeId)) return;
      const target = nodes.find((n) => n.id === nodeId);
      if (!target || target.type !== 'video') return;

      const isSimulatedExport =
        !target.data.videoUrl && !target.data.videoAssetId && Boolean(target.data.videoPosterUrl);

      downloadingVideoIdsRef.current.add(nodeId);
      setDownloadingVideoIds((prev) => {
        const next = new Set(prev);
        next.add(nodeId);
        return next;
      });

      if (isSimulatedExport) {
        showToast('正在导出视频...');
      }

      try {
        const result = await downloadVideoNode(target);
        showToast(
          result.format === 'video'
            ? `已开始下载视频：${result.filename}`
            : `已下载视频封面：${result.filename}`
        );
      } catch {
        showToast('视频下载失败，请稍后重试');
      } finally {
        downloadingVideoIdsRef.current.delete(nodeId);
        setDownloadingVideoIds((prev) => {
          const next = new Set(prev);
          next.delete(nodeId);
          return next;
        });
      }
    },
    [nodes, showToast]
  );

  const handleQuickAddNode = useCallback(
    (type: NodeType) => {
      const world = screenToWorld(containerSize.width / 2, containerSize.height / 2);
      const half = NODE_DEFAULT_HALF_SIZE[type];
      const step = quickAddCascadeRef.current % 5;
      quickAddCascadeRef.current += 1;
      const offset = step * 28;
      addNode(type, Math.round(world.x - half.hw + offset), Math.round(world.y - half.hh + offset));
      setToolMode('select');
    },
    [screenToWorld, containerSize.width, containerSize.height, addNode]
  );

  const hiddenNodeIds = useMemo(
    () => getCombinedHiddenNodeIds(nodes, activeTagFilters, tagFilterMode),
    [nodes, activeTagFilters, tagFilterMode]
  );

  useEffect(() => {
    setSelectedNodeIds((prev) => {
      if (prev.length === 0) return prev;
      const next = prev.filter((id) => !hiddenNodeIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [hiddenNodeIds, setSelectedNodeIds]);

  useEffect(() => {
    if (!selectedEdgeId) return;
    const edge = edges.find((e) => e.id === selectedEdgeId);
    if (!edge) return;
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const effSource = getTopmostCollapsedAncestor(edge.sourceId, nodeMap)?.id ?? edge.sourceId;
    const effTarget = getTopmostCollapsedAncestor(edge.targetId, nodeMap)?.id ?? edge.targetId;
    if (hiddenNodeIds.has(effSource) || hiddenNodeIds.has(effTarget)) {
      setSelectedEdgeId(null);
    }
  }, [edges, nodes, hiddenNodeIds, selectedEdgeId, setSelectedEdgeId]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const width = el.clientWidth;
      const height = el.clientHeight;
      setContainerSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height }
      );
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Auto-collapse expanded multi-media strip if node disappears, loses group state, or selection changes
  useEffect(() => {
    if (!expandedGroupNodeId) return;
    const target = nodes.find((n) => n.id === expandedGroupNodeId);
    const hasMultiMedia =
      Boolean(target) &&
      ((target!.type === 'image' && (target!.data.imageGroup?.length ?? 0) > 1) ||
        (target!.type === 'video' && (target!.data.videoGroup?.length ?? 0) > 1));
    if (!hasMultiMedia || selectedNode?.id !== expandedGroupNodeId) {
      setExpandedGroupNodeId(null);
    }
  }, [expandedGroupNodeId, nodes, selectedNode?.id]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-modal-wheel-lock="true"]')) {
        e.preventDefault();
        return;
      }
      if (target?.closest('[data-wheel-scroll="true"]') && !e.ctrlKey && !e.metaKey) {
        return;
      }
      if (target?.closest('[data-wheel-switch="true"]') && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      cancelFocusAnimation();
      const rect = el.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      zoomAtPoint(sx, sy, e.deltaY);
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [zoomAtPoint, cancelFocusAnimation]);

  // Global keyboard shortcuts
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      return (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable
      );
    };

    const handleUndoAction = () => {
      const label = undo();
      if (label) showToast(`已撤销：${label}`);
    };

    const handleRedoAction = () => {
      const label = redo();
      if (label) showToast(`已重做：${label}`);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const isMod = e.metaKey || e.ctrlKey;
      const lowerKey = e.key.toLowerCase();
      const modalOpen = Boolean(editingTextNodeId || editingImageNodeId || showShortcutsModal);

      if (e.code === 'Space') {
        e.preventDefault();
        setIsSpacePressed(true);
      } else if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        if (!editingTextNodeId && !editingImageNodeId) {
          e.preventDefault();
          setShowShortcutsModal((v) => !v);
        }
      } else if (isMod && lowerKey === 'z' && !e.shiftKey && !e.altKey) {
        if (!modalOpen) {
          e.preventDefault();
          handleUndoAction();
        }
      } else if (
        (isMod && lowerKey === 'y' && !e.shiftKey && !e.altKey) ||
        (isMod && lowerKey === 'z' && e.shiftKey && !e.altKey)
      ) {
        if (!modalOpen) {
          e.preventDefault();
          handleRedoAction();
        }
      } else if (isMod && lowerKey === 'g' && !e.shiftKey && !e.altKey) {
        if (!modalOpen && selectedNodeIds.length >= 2) {
          e.preventDefault();
          const created = createGroupFromSelection(selectedNodeIds);
          if (created) showToast(`已创建分组「${created.title}」`);
        }
      } else if (isMod && lowerKey === 'g' && e.shiftKey && !e.altKey) {
        if (!modalOpen && selectedNode && selectedNode.type === 'container') {
          e.preventDefault();
          ungroupContainer(selectedNode.id);
          showToast('已解散分组');
        }
      } else if (isMod && lowerKey === 'a') {
        if (!modalOpen) {
          e.preventDefault();
          setSelectedNodeIds(nodes.filter((n) => !hiddenNodeIds.has(n.id)).map((n) => n.id));
          setSelectedEdgeId(null);
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedEdgeId && !modalOpen) {
          e.preventDefault();
          cutEdge(selectedEdgeId);
        } else if (selectedNodeIds.length > 0 && !modalOpen) {
          e.preventDefault();
          const count = selectedNodeIds.length;
          deleteNodes(selectedNodeIds);
          if (count > 1) showToast(`已删除 ${count} 个节点`);
        }
      } else if (!isMod && !e.shiftKey && !e.altKey && !modalOpen) {
        if (lowerKey === 'v') {
          e.preventDefault();
          setToolMode('select');
        } else if (lowerKey === 'h') {
          e.preventDefault();
          setToolMode('pan');
        } else if (lowerKey === 'i') {
          e.preventDefault();
          handleQuickAddNode('image');
        } else if (lowerKey === 'm') {
          e.preventDefault();
          handleQuickAddNode('video');
        } else if (lowerKey === 't') {
          e.preventDefault();
          handleQuickAddNode('text');
        } else if (lowerKey === 'n') {
          e.preventDefault();
          handleQuickAddNode('annotation');
        } else if (lowerKey === 'f') {
          e.preventDefault();
          handleQuickAddNode('container');
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          const delta = e.key === 'ArrowRight' ? 1 : -1;
          if (
            selectedNode &&
            selectedNode.type === 'image' &&
            (selectedNode.data.imageGroup?.length ?? 0) > 1
          ) {
            e.preventDefault();
            const currIdx = selectedNode.data.activeImageIndex ?? 0;
            selectImageGroupIndex(selectedNode.id, currIdx + delta);
          } else if (
            selectedNode &&
            selectedNode.type === 'video' &&
            (selectedNode.data.videoGroup?.length ?? 0) > 1
          ) {
            e.preventDefault();
            const currIdx = selectedNode.data.activeVideoIndex ?? 0;
            selectVideoGroupIndex(selectedNode.id, currIdx + delta);
          }
        } else if (e.key === '0') {
          e.preventDefault();
          fitToView(containerSize.width, containerSize.height);
        } else if (e.key === 'Escape') {
          if (expandedGroupNodeId) {
            setExpandedGroupNodeId(null);
            return;
          }
          setContextMenu(null);
          setSelectedEdgeId(null);
          setSelectedNodeIds([]);
          setMarqueeBox(null);
          setEditingImageNodeId(null);
          setShowShortcutsModal(false);
        }
      } else if (e.key === 'Escape') {
        if (expandedGroupNodeId) {
          setExpandedGroupNodeId(null);
          return;
        }
        setContextMenu(null);
        setSelectedEdgeId(null);
        setSelectedNodeIds([]);
        setMarqueeBox(null);
        setEditingImageNodeId(null);
        setShowShortcutsModal(false);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsSpacePressed(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    nodes,
    hiddenNodeIds,
    selectedNode,
    selectedNodeIds,
    selectedEdgeId,
    expandedGroupNodeId,
    editingTextNodeId,
    editingImageNodeId,
    showShortcutsModal,
    containerSize.width,
    containerSize.height,
    undo,
    redo,
    createGroupFromSelection,
    ungroupContainer,
    cutEdge,
    deleteNodes,
    selectImageGroupIndex,
    selectVideoGroupIndex,
    handleQuickAddNode,
    fitToView,
    setSelectedEdgeId,
    setSelectedNodeIds,
    showToast,
  ]);

  // Canvas stage interaction:
  // - Middle Mouse / Space / Hand Mode: Pan viewport
  // - Select Mode Left Drag on empty stage: Rectangular Marquee Selection
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const isMiddle = e.button === 1;
    const isLeft = e.button === 0;
    if (!isMiddle && !isLeft) return;

    setContextMenu(null);
    setExpandedGroupNodeId(null);

    if (isMiddle || isSpacePressed || toolMode === 'pan') {
      e.preventDefault();
      cancelFocusAnimation();
      setIsPanning(true);

      const handleMove = (moveEvt: PointerEvent) => {
        panBy(moveEvt.movementX, moveEvt.movementY);
      };

      const handleUp = () => {
        setIsPanning(false);
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', handleUp);
      };

      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', handleUp);
      return;
    }

    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;

    const startSx = e.clientX - rect.left;
    const startSy = e.clientY - rect.top;
    const startWorld = screenToWorld(startSx, startSy);
    const preserveExisting = e.shiftKey || e.metaKey || e.ctrlKey;
    const baseSelectedIds = preserveExisting ? [...selectedNodeIds] : [];
    let moved = false;

    const handleMove = (moveEvt: PointerEvent) => {
      const curSx = moveEvt.clientX - rect.left;
      const curSy = moveEvt.clientY - rect.top;
      if (!moved && Math.hypot(curSx - startSx, curSy - startSy) > 3) {
        moved = true;
      }
      if (!moved) return;

      const left = Math.min(startSx, curSx);
      const top = Math.min(startSy, curSy);
      const width = Math.abs(curSx - startSx);
      const height = Math.abs(curSy - startSy);
      setMarqueeBox({ left, top, width, height });

      const curWorld = screenToWorld(curSx, curSy);
      const worldMinX = Math.min(startWorld.x, curWorld.x);
      const worldMinY = Math.min(startWorld.y, curWorld.y);
      const worldMaxX = Math.max(startWorld.x, curWorld.x);
      const worldMaxY = Math.max(startWorld.y, curWorld.y);

      const hitIds = nodes
        .filter(
          (n) =>
            !hiddenNodeIds.has(n.id) &&
            n.x < worldMaxX &&
            n.x + n.width > worldMinX &&
            n.y < worldMaxY &&
            n.y + n.height > worldMinY
        )
        .filter((n) => {
          if (n.type !== 'container' || n.data.collapsed) return true;
          const startedInside =
            startWorld.x > n.x + 8 &&
            startWorld.x < n.x + n.width - 8 &&
            startWorld.y > n.y + 42 &&
            startWorld.y < n.y + n.height - 8;
          return !startedInside;
        })
        .map((n) => n.id);

      const nextSelected = preserveExisting
        ? Array.from(new Set([...baseSelectedIds, ...hitIds]))
        : hitIds;
      setSelectedNodeIds(nextSelected);
      setSelectedEdgeId(null);
    };

    const handleUp = () => {
      setMarqueeBox(null);
      if (!moved && !preserveExisting) {
        setSelectedNodeIds([]);
        setSelectedEdgeId(null);
      }
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  // Single & Multi-Node Selection + Smart Alignment Guides & Magnetic Spacing Move Handler
  const handleNodePointerDown = useCallback(
    (nodeId: string, e: React.PointerEvent) => {
      if (toolMode === 'pan' || isSpacePressed) {
        e.preventDefault();
        cancelFocusAnimation();
        setIsPanning(true);
        const handlePanMove = (moveEvt: PointerEvent) => {
          panBy(moveEvt.movementX, moveEvt.movementY);
        };
        const handlePanUp = () => {
          setIsPanning(false);
          window.removeEventListener('pointermove', handlePanMove);
          window.removeEventListener('pointerup', handlePanUp);
        };
        window.addEventListener('pointermove', handlePanMove);
        window.addEventListener('pointerup', handlePanUp);
        return;
      }

      const isMultiModifier = e.shiftKey || e.metaKey || e.ctrlKey;
      const wasSelected = selectedNodeIds.includes(nodeId);

      let dragIds: string[];
      if (isMultiModifier) {
        dragIds = wasSelected ? selectedNodeIds : [...selectedNodeIds, nodeId];
        if (!wasSelected) {
          setSelectedNodeIds(dragIds);
        }
      } else {
        dragIds = wasSelected ? selectedNodeIds : [nodeId];
        if (!wasSelected) {
          setSelectedNodeIds(dragIds);
        }
      }

      setSelectedEdgeId(null);
      setContextMenu(null);

      const descendants = collectDescendantIds(nodes, dragIds);
      const effectiveMoveIds = Array.from(new Set([...dragIds, ...descendants]));
      const excludedSet = new Set(effectiveMoveIds);

      const dragStartSnapshot = captureSnapshot();
      const initialPositions = new Map<string, { x: number; y: number }>();

      // Compute combined initial bounding box of the dragged unit for Smart Guides
      let boxMinX = Infinity;
      let boxMinY = Infinity;
      let boxMaxX = -Infinity;
      let boxMaxY = -Infinity;

      for (const n of nodes) {
        if (excludedSet.has(n.id)) {
          initialPositions.set(n.id, { x: n.x, y: n.y });
          boxMinX = Math.min(boxMinX, n.x);
          boxMinY = Math.min(boxMinY, n.y);
          boxMaxX = Math.max(boxMaxX, n.x + n.width);
          boxMaxY = Math.max(boxMaxY, n.y + n.height);
        }
      }

      const initialBox = {
        left: boxMinX,
        top: boxMinY,
        width: Math.max(1, boxMaxX - boxMinX),
        height: Math.max(1, boxMaxY - boxMinY),
      };

      // Peer nodes eligible for smart alignment & equal-spacing snapping
      const peerNodes = nodes.filter(
        (n) => !excludedSet.has(n.id) && !hiddenNodeIds.has(n.id)
      );

      const anchorInit = initialPositions.get(nodeId);
      const anchorNode = nodes.find((n) => n.id === nodeId);
      const startClientX = e.clientX;
      const startClientY = e.clientY;
      let moved = false;

      setIsDraggingNode(true);

      const handleMove = (moveEvt: PointerEvent) => {
        if (!moved && Math.hypot(moveEvt.clientX - startClientX, moveEvt.clientY - startClientY) > 2) {
          moved = true;
        }
        if (!moved || !anchorInit) return;

        const k = viewportRef.current.k;
        const rawDx = (moveEvt.clientX - startClientX) / k;
        const rawDy = (moveEvt.clientY - startClientY) / k;

        let appliedDx = rawDx;
        let appliedDy = rawDy;

        if (moveEvt.altKey) {
          // Holding Alt bypasses both smart guides and grid snapping for pixel-free micro positioning
          setActiveSmartGuides((prev) =>
            prev.lines.length === 0 && prev.spacings.length === 0
              ? prev
              : { lines: [], spacings: [] }
          );
        } else {
          const rawDragRect = {
            left: initialBox.left + rawDx,
            top: initialBox.top + rawDy,
            width: initialBox.width,
            height: initialBox.height,
          };

          const guideResult = computeSmartGuides(rawDragRect, peerNodes, k);

          if (guideResult.snappedX) {
            appliedDx = rawDx + guideResult.dx;
          } else if (snapToGrid) {
            appliedDx = snapToGridValue(anchorInit.x + rawDx, true) - anchorInit.x;
          }

          if (guideResult.snappedY) {
            appliedDy = rawDy + guideResult.dy;
          } else if (snapToGrid) {
            appliedDy = snapToGridValue(anchorInit.y + rawDy, true) - anchorInit.y;
          }

          setActiveSmartGuides({
            lines: guideResult.lines,
            spacings: guideResult.spacings,
          });
        }

        const updates: Record<string, { x: number; y: number }> = {};
        initialPositions.forEach((pos, id) => {
          updates[id] = { x: pos.x + appliedDx, y: pos.y + appliedDy };
        });
        setNodesPositions(updates, { recordHistory: false });

        if (anchorNode) {
          const hoveredContainer = findDropTargetContainer(nodes, anchorNode, excludedSet, {
            x: anchorInit.x + appliedDx + anchorNode.width / 2,
            y: anchorInit.y + appliedDy + anchorNode.height / 2,
          });
          setDropTargetContainerId(hoveredContainer?.id ?? null);
        }
      };

      const handleUp = () => {
        setIsDraggingNode(false);
        setDropTargetContainerId(null);
        setActiveSmartGuides({ lines: [], spacings: [] });
        if (moved) {
          const membership = reconcileContainerMembership(dragIds, { recordHistory: false });
          const hasAttached = membership.attachedTitles.length > 0;
          const hasDetached = membership.detachedCount > 0;
          const historyLabel =
            hasAttached && hasDetached
              ? '调整所属分组'
              : hasAttached
              ? '移入分组'
              : hasDetached
              ? '移出分组'
              : dragIds.length > 1
              ? '批量移动节点'
              : '移动节点';
          commitSnapshot(dragStartSnapshot, historyLabel);

          if (membership.attachedTitles.length === 1 && !hasDetached) {
            showToast(`已加入分组「${membership.attachedTitles[0]}」`);
          } else if (hasAttached && !hasDetached) {
            showToast('已加入分组');
          } else if (hasDetached && !hasAttached) {
            showToast('已移出分组');
          } else if (hasAttached && hasDetached) {
            showToast('已更新节点所属分组');
          }
        } else {
          if (isMultiModifier && wasSelected) {
            setSelectedNodeIds((prev) => prev.filter((id) => id !== nodeId));
          } else if (!isMultiModifier && dragIds.length > 1) {
            setSelectedNodeIds([nodeId]);
          }
        }
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', handleUp);
      };

      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', handleUp);
    },
    [
      toolMode,
      isSpacePressed,
      nodes,
      hiddenNodeIds,
      selectedNodeIds,
      snapToGrid,
      panBy,
      captureSnapshot,
      commitSnapshot,
      reconcileContainerMembership,
      setNodesPositions,
      setSelectedEdgeId,
      setSelectedNodeIds,
      showToast,
    ]
  );

  const handleContainerResizePointerDown = useCallback(
    (nodeId: string, direction: ResizeDirection, e: React.PointerEvent) => {
      if (e.button !== 0) return;
      const target = nodes.find((n) => n.id === nodeId);
      if (!target) return;
      if (target.type === 'container' && target.data.collapsed) return;
      if (target.type !== 'container' && target.type !== 'annotation') return;

      e.stopPropagation();
      e.preventDefault();
      setSelectedEdgeId(null);
      setContextMenu(null);

      const beforeSnapshot = captureSnapshot();
      const init = {
        x: target.x,
        y: target.y,
        width: target.width,
        height: target.height,
      };
      const startClientX = e.clientX;
      const startClientY = e.clientY;
      const minWidth = target.type === 'annotation' ? 150 : 220;
      const minHeight = target.type === 'annotation' ? 110 : 140;

      const cursorMap: Record<ResizeDirection, string> = {
        nw: 'nwse-resize',
        se: 'nwse-resize',
        ne: 'nesw-resize',
        sw: 'nesw-resize',
        n: 'ns-resize',
        s: 'ns-resize',
        e: 'ew-resize',
        w: 'ew-resize',
      };
      const prevBodyCursor = document.body.style.cursor;
      document.body.style.cursor = cursorMap[direction];

      setResizingNodeId(nodeId);
      let changed = false;

      const handleMove = (moveEvt: PointerEvent) => {
        const k = viewportRef.current.k;
        const dx = (moveEvt.clientX - startClientX) / k;
        const dy = (moveEvt.clientY - startClientY) / k;

        let nextX = init.x;
        let nextY = init.y;
        let nextW = init.width;
        let nextH = init.height;

        if (direction.includes('e')) {
          nextW = Math.max(minWidth, Math.round(init.width + dx));
        }
        if (direction.includes('w')) {
          nextW = Math.max(minWidth, Math.round(init.width - dx));
          nextX = init.x + (init.width - nextW);
        }
        if (direction.includes('s')) {
          nextH = Math.max(minHeight, Math.round(init.height + dy));
        }
        if (direction.includes('n')) {
          nextH = Math.max(minHeight, Math.round(init.height - dy));
          nextY = init.y + (init.height - nextH);
        }

        if (
          nextX !== init.x ||
          nextY !== init.y ||
          nextW !== init.width ||
          nextH !== init.height
        ) {
          changed = true;
        }

        setNodeBounds(
          nodeId,
          { x: nextX, y: nextY, width: nextW, height: nextH },
          { recordHistory: false }
        );
      };

      const handleUp = () => {
        document.body.style.cursor = prevBodyCursor;
        setResizingNodeId(null);
        if (changed) {
          commitSnapshot(
            beforeSnapshot,
            target.type === 'annotation' ? '调整注释大小' : '调整分组大小'
          );
        }
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', handleUp);
      };

      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', handleUp);
    },
    [nodes, captureSnapshot, commitSnapshot, setNodeBounds, setSelectedEdgeId]
  );

  const handleStageDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-node-id], [data-no-drag="true"]')) return;
    const rect = containerRef.current?.getBoundingClientRect();
    const sx = e.clientX - (rect?.left ?? 0);
    const sy = e.clientY - (rect?.top ?? 0);
    const world = screenToWorld(sx, sy);

    setContextMenu({
      kind: 'add-node',
      screenX: sx,
      screenY: sy,
      worldX: world.x,
      worldY: world.y,
    });
  };

  const handleStartConnection = useCallback(
    (
      anchorNodeId: string,
      clientX: number,
      clientY: number,
      direction: 'outgoing' | 'incoming' = 'outgoing'
    ) => {
      const anchorNode = nodes.find((n) => n.id === anchorNodeId);
      const rect = containerRef.current?.getBoundingClientRect();
      if (!anchorNode || !rect) return;

      const isIncoming = direction === 'incoming';
      const anchorWing = getNodeHorizontalWingOffset(anchorNode);
      const startX = isIncoming
        ? anchorNode.x - anchorWing
        : anchorNode.x + anchorNode.width + anchorWing;
      const startY = anchorNode.y + anchorNode.height / 2;

      const updateDrag = (cx: number, cy: number): DragConnectionState => {
        const sx = cx - rect.left;
        const sy = cy - rect.top;
        const world = screenToWorld(sx, sy);

        const zoomScale = Math.max(0.05, viewportRef.current.k);
        const portCenterOffsetX = 24 / zoomScale;

        let snapTargetId: string | null = null;
        let finalX = world.x;
        let finalY = world.y;
        let bestDist = Math.max(48, 44 / zoomScale);

        for (const candidate of nodes) {
          if (candidate.id === anchorNodeId || hiddenNodeIds.has(candidate.id)) {
            continue;
          }
          const allowed = isIncoming
            ? canCanvasNodesConnect(candidate, anchorNode)
            : canCanvasNodesConnect(anchorNode, candidate);
          if (!allowed) continue;

          const candWing = getNodeHorizontalWingOffset(candidate);
          const handleX = isIncoming
            ? candidate.x + candidate.width + candWing
            : candidate.x - candWing;
          const handleY = candidate.y + candidate.height / 2;
          const dEdge = Math.hypot(world.x - handleX, world.y - handleY);
          const portCenterX = isIncoming
            ? handleX + portCenterOffsetX
            : handleX - portCenterOffsetX;
          const dPort = Math.hypot(world.x - portCenterX, world.y - handleY);
          const d = Math.min(dEdge, dPort);
          const insideCardSide = isIncoming
            ? world.x >= candidate.x + candidate.width * 0.55 &&
              world.x <= candidate.x + candidate.width + candWing + Math.max(20, 36 / zoomScale) &&
              world.y >= candidate.y - 12 &&
              world.y <= candidate.y + candidate.height + 12
            : world.x >= candidate.x - candWing - Math.max(20, 36 / zoomScale) &&
              world.x <= candidate.x + candidate.width * 0.45 &&
              world.y >= candidate.y - 12 &&
              world.y <= candidate.y + candidate.height + 12;

          if (d < bestDist || insideCardSide) {
            bestDist = d;
            snapTargetId = candidate.id;
            finalX = handleX;
            finalY = handleY;
          }
        }

        return {
          sourceId: anchorNodeId,
          direction,
          startX,
          startY,
          currentX: finalX,
          currentY: finalY,
          snapTargetId,
        };
      };

      setDragConnection(updateDrag(clientX, clientY));

      const handleMove = (moveEvt: PointerEvent) => {
        setDragConnection(updateDrag(moveEvt.clientX, moveEvt.clientY));
      };

      const handleUp = (upEvt: PointerEvent) => {
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', handleUp);

        const finalState = updateDrag(upEvt.clientX, upEvt.clientY);
        setDragConnection(null);

        if (finalState.snapTargetId) {
          if (isIncoming) {
            connectEdge(finalState.snapTargetId, anchorNodeId);
            setSelectedNodeId(anchorNodeId);
          } else {
            connectEdge(anchorNodeId, finalState.snapTargetId);
            setSelectedNodeId(finalState.snapTargetId);
          }
        } else {
          const sx = upEvt.clientX - rect.left;
          const sy = upEvt.clientY - rect.top;
          const world = screenToWorld(sx, sy);

          if (isIncoming) {
            // If dragging into an image node from a video node, block and inform user
            if (anchorNode.type === 'image') {
              const droppedOnVideo = nodes.some((candidate) => {
                if (
                  candidate.id === anchorNodeId ||
                  hiddenNodeIds.has(candidate.id) ||
                  candidate.type !== 'video'
                ) {
                  return false;
                }
                const candWing = getNodeHorizontalWingOffset(candidate);
                return (
                  world.x >= candidate.x - candWing - 8 &&
                  world.x <= candidate.x + candidate.width + candWing + 28 &&
                  world.y >= candidate.y - 12 &&
                  world.y <= candidate.y + candidate.height + 12
                );
              });
              if (droppedOnVideo) {
                showToast('视频节点不支持作为图片节点的参考');
                return;
              }
            }

            setContextMenu({
              kind: 'drag-in',
              targetId: anchorNodeId,
              screenX: sx,
              screenY: sy,
              worldX: world.x,
              worldY: world.y,
              placedAtDrop: true,
            });
            return;
          }

          // Silently cancel wire drop if released over a locally uploaded image or video node
          const droppedOnUploadedMedia = nodes.some((candidate) => {
            if (candidate.id === anchorNodeId || hiddenNodeIds.has(candidate.id) || !isUploadedMediaNode(candidate)) {
              return false;
            }
            const targetWing = getNodeHorizontalWingOffset(candidate);
            return (
              world.x >= candidate.x - targetWing - 28 &&
              world.x <= candidate.x + candidate.width + targetWing + 8 &&
              world.y >= candidate.y - 12 &&
              world.y <= candidate.y + candidate.height + 12
            );
          });
          if (droppedOnUploadedMedia) {
            return;
          }

          // If dragging from a video node and dropping onto an image node, block and inform user
          if (anchorNode.type === 'video') {
            const droppedOnImage = nodes.some(
              (candidate) =>
                candidate.type === 'image' &&
                !hiddenNodeIds.has(candidate.id) &&
                world.x >= candidate.x - 28 &&
                world.x <= candidate.x + candidate.width + 8 &&
                world.y >= candidate.y - 12 &&
                world.y <= candidate.y + candidate.height + 12
            );
            if (droppedOnImage) {
              showToast('视频节点不支持作为图片节点的参考');
              return;
            }
          }

          setContextMenu({
            kind: 'drag-out',
            sourceId: anchorNodeId,
            screenX: sx,
            screenY: sy,
            worldX: world.x,
            worldY: world.y,
          });
        }
      };

      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', handleUp);
    },
    [nodes, hiddenNodeIds, screenToWorld, connectEdge, setSelectedNodeId, showToast]
  );

  const handleQuickDragMenu = useCallback(
    (sourceId: string, clientX: number, clientY: number) => {
      const source = nodes.find((n) => n.id === sourceId);
      const rect = containerRef.current?.getBoundingClientRect();
      if (!source || !rect) return;
      const sx = clientX - rect.left + 16;
      const sy = clientY - rect.top - 40;
      const world = screenToWorld(sx, sy);
      setContextMenu({
        kind: 'drag-out',
        sourceId,
        screenX: sx,
        screenY: sy,
        worldX: source.x + source.width + 140,
        worldY: world.y + 40,
      });
    },
    [nodes, screenToWorld]
  );

  const handleQuickInputMenu = useCallback(
    (targetId: string, clientX: number, clientY: number) => {
      const target = nodes.find((n) => n.id === targetId);
      const rect = containerRef.current?.getBoundingClientRect();
      if (!target || !rect) return;
      const sx = clientX - rect.left - 268;
      const sy = clientY - rect.top - 60;
      const targetWing = getNodeHorizontalWingOffset(target);
      setContextMenu({
        kind: 'drag-in',
        targetId,
        screenX: sx,
        screenY: sy,
        worldX: target.x - targetWing - 110,
        worldY: target.y + target.height / 2,
        placedAtDrop: false,
      });
    },
    [nodes]
  );

  const handleCreateNodeFromMenu = (
    type: NodeType,
    worldX: number,
    worldY: number,
    connectFromId?: string,
    connectToId?: string
  ) => {
    addNode(
      type,
      worldX,
      worldY,
      connectFromId ? { connectFromId } : connectToId ? { connectToId } : undefined
    );
  };

  const handleUploadAssetAt = useCallback(
    (file: File, worldX: number, worldY: number) => {
      if (file.type.startsWith('image/')) {
        saveMediaBlob(file, file.name).then(({ assetId, objectUrl }) => {
          const img = new Image();
          img.onload = () => {
            const dims = getDimensionsForMediaSize(img.naturalWidth, img.naturalHeight);
            addNode(
              'image',
              Math.round(worldX - dims.width / 2),
              Math.round(worldY - dims.height / 2),
              {
                title: file.name.replace(/\.[^/.]+$/, '') || 'Image',
                width: dims.width,
                height: dims.height,
                status: 'ready',
                data: {
                  mediaSource: 'uploaded',
                  imageUrl: objectUrl,
                  imageAssetId: assetId,
                  naturalWidth: img.naturalWidth,
                  naturalHeight: img.naturalHeight,
                  aspectRatio: dims.aspectRatio,
                  imageEdits: { filter: 'none', rotation: 0, flipH: false },
                },
              }
            );
          };
          img.src = objectUrl;
        });
      } else if (file.type.startsWith('video/')) {
        saveMediaBlob(file, file.name).then(({ assetId, objectUrl }) => {
          probeVideoDimensions(objectUrl).then((meta) => {
            const fallbackDims = getDimensionsForAspectRatio('16:9');
            const dims = meta
              ? getDimensionsForMediaSize(meta.width, meta.height)
              : { ...fallbackDims, aspectRatio: '16:9' as AspectRatioOption };
            addNode(
              'video',
              Math.round(worldX - dims.width / 2),
              Math.round(worldY - dims.height / 2),
              {
                title: file.name.replace(/\.[^/.]+$/, '') || 'Video',
                width: dims.width,
                height: dims.height,
                status: 'ready',
                data: {
                  mediaSource: 'uploaded',
                  videoUrl: objectUrl,
                  videoAssetId: assetId,
                  isSimulatedVideo: false,
                  videoPosterUrl: meta?.posterUrl,
                  videoTitle: file.name,
                  naturalWidth: meta?.width,
                  naturalHeight: meta?.height,
                  aspectRatio: dims.aspectRatio,
                },
              }
            );
          });
        });
      }
    },
    [addNode]
  );

  const handleUploadReferenceFiles = useCallback(
    async (
      targetNodeId: string,
      fileList: FileList | File[],
      anchor?: { x: number; y: number }
    ) => {
      const targetNode = nodes.find((n) => n.id === targetNodeId);
      if (!targetNode) return;
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const allowVideo = targetNode.type !== 'image';
      let skippedCount = 0;
      const supportedFiles = files.filter((file) => {
        if (file.type.startsWith('image/')) return true;
        if (allowVideo && file.type.startsWith('video/')) return true;
        skippedCount += 1;
        return false;
      });

      if (supportedFiles.length === 0) {
        showToast(allowVideo ? '仅支持上传图片或视频文件' : '图片节点仅支持上传图片作为输入参考');
        return;
      }

      const prepared = await Promise.all(
        supportedFiles.map(async (file): Promise<UploadedReferenceDraft | null> => {
          try {
            if (file.type.startsWith('image/')) {
              const { assetId, objectUrl } = await saveMediaBlob(file, file.name);
              const naturalSize = await new Promise<{ width: number; height: number } | null>(
                (resolve) => {
                  const img = new Image();
                  img.onload = () =>
                    resolve({ width: img.naturalWidth, height: img.naturalHeight });
                  img.onerror = () => resolve(null);
                  img.src = objectUrl;
                }
              );
              const fallbackDims = getDimensionsForAspectRatio('1:1');
              const dims = naturalSize
                ? getDimensionsForMediaSize(naturalSize.width, naturalSize.height)
                : { ...fallbackDims, aspectRatio: '1:1' as AspectRatioOption };
              return {
                type: 'image',
                title: file.name.replace(/\.[^/.]+$/, '') || 'Image',
                width: dims.width,
                height: dims.height,
                data: {
                  mediaSource: 'uploaded',
                  imageUrl: objectUrl,
                  imageAssetId: assetId,
                  naturalWidth: naturalSize?.width,
                  naturalHeight: naturalSize?.height,
                  aspectRatio: dims.aspectRatio,
                  imageEdits: { filter: 'none', rotation: 0, flipH: false },
                },
              };
            }

            if (file.type.startsWith('video/')) {
              const { assetId, objectUrl } = await saveMediaBlob(file, file.name);
              const meta = await probeVideoDimensions(objectUrl);
              const fallbackDims = getDimensionsForAspectRatio('16:9');
              const dims = meta
                ? getDimensionsForMediaSize(meta.width, meta.height)
                : { ...fallbackDims, aspectRatio: '16:9' as AspectRatioOption };
              return {
                type: 'video',
                title: file.name.replace(/\.[^/.]+$/, '') || 'Video',
                width: dims.width,
                height: dims.height,
                data: {
                  mediaSource: 'uploaded',
                  videoUrl: objectUrl,
                  videoAssetId: assetId,
                  isSimulatedVideo: false,
                  videoPosterUrl: meta?.posterUrl,
                  videoTitle: file.name,
                  naturalWidth: meta?.width,
                  naturalHeight: meta?.height,
                  aspectRatio: dims.aspectRatio,
                },
              };
            }
          } catch {
            return null;
          }
          return null;
        })
      );

      const drafts = prepared.filter((d): d is UploadedReferenceDraft => Boolean(d));
      if (drafts.length === 0) return;

      const created = addUploadedReferencesForNode(targetNodeId, drafts, anchor);
      if (created.length > 0) {
        const suffix = skippedCount > 0 ? `（已跳过 ${skippedCount} 个不支持的文件）` : '';
        showToast(
          created.length === 1
            ? `已上传并关联「${created[0].title}」${suffix}`
            : `已上传并关联 ${created.length} 个素材${suffix}`
        );
      }
    },
    [nodes, addUploadedReferencesForNode, showToast]
  );

  // Direct OS file drag-and-drop onto canvas stage
  const handleStageDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    fileDragCounterRef.current += 1;
    setIsFileDragOver(true);
  };

  const handleStageDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleStageDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    fileDragCounterRef.current = Math.max(0, fileDragCounterRef.current - 1);
    if (fileDragCounterRef.current === 0) {
      setIsFileDragOver(false);
    }
  };

  const handleStageDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    fileDragCounterRef.current = 0;
    setIsFileDragOver(false);
    const files = Array.from(e.dataTransfer.files).filter(
      (f) => f.type.startsWith('image/') || f.type.startsWith('video/')
    );
    if (files.length === 0) return;

    const rect = containerRef.current?.getBoundingClientRect();
    const sx = e.clientX - (rect?.left ?? 0);
    const sy = e.clientY - (rect?.top ?? 0);
    const baseWorld = screenToWorld(sx, sy);

    files.forEach((file, idx) => {
      handleUploadAssetAt(file, baseWorld.x + idx * 48, baseWorld.y + idx * 36);
    });
    showToast(`已导入 ${files.length} 个本地媒体节点`);
  };

  const handleApplyImageEdit = useCallback(
    async (nodeId: string, result: ImageEditBakeResult) => {
      const target = nodes.find((n) => n.id === nodeId);
      if (!target || target.type !== 'image') return;

      const ext = result.blob.type === 'image/png' ? 'png' : 'jpg';
      const { assetId, objectUrl } = await saveMediaBlob(
        result.blob,
        `${target.title || 'edited-image'}.${ext}`
      );
      const dims = getDimensionsForMediaSize(result.naturalWidth, result.naturalHeight);

      updateNode(
        nodeId,
        (prev) => {
          const preservedSource = prev.data.mediaSource ?? resolveNodeMediaSource(prev) ?? 'generated';
          const hasOriginal = Boolean(
            prev.data.originalImageUrl || prev.data.originalImageAssetId
          );

          return {
            ...prev,
            status: 'ready',
            x: Math.round(prev.x + (prev.width - dims.width) / 2),
            y: Math.round(prev.y + (prev.height - dims.height) / 2),
            width: dims.width,
            height: dims.height,
            data: {
              ...prev.data,
              mediaSource: preservedSource,
              originalImageUrl: hasOriginal ? prev.data.originalImageUrl : prev.data.imageUrl,
              originalImageAssetId: hasOriginal
                ? prev.data.originalImageAssetId
                : prev.data.imageAssetId,
              originalNaturalWidth: hasOriginal
                ? prev.data.originalNaturalWidth
                : prev.data.naturalWidth,
              originalNaturalHeight: hasOriginal
                ? prev.data.originalNaturalHeight
                : prev.data.naturalHeight,
              imageUrl: objectUrl,
              imageAssetId: assetId,
              naturalWidth: result.naturalWidth,
              naturalHeight: result.naturalHeight,
              aspectRatio: dims.aspectRatio,
              imageEdits: { filter: 'none', rotation: 0, flipH: false, flipV: false },
            },
          };
        },
        { historyLabel: '编辑图片' }
      );
      showToast('已应用图片编辑');
    },
    [nodes, updateNode, showToast]
  );

  const handleRestoreOriginalImage = useCallback(
    async (nodeId: string) => {
      const target = nodes.find((n) => n.id === nodeId);
      if (!target || target.type !== 'image') return;

      let restoredUrl = target.data.originalImageUrl;
      if (!restoredUrl && target.data.originalImageAssetId) {
        restoredUrl = (await loadMediaObjectUrl(target.data.originalImageAssetId)) ?? undefined;
      }

      const finalUrl = restoredUrl || target.data.imageUrl;
      const origW = target.data.originalNaturalWidth ?? target.data.naturalWidth;
      const origH = target.data.originalNaturalHeight ?? target.data.naturalHeight;
      const dims = origW && origH ? getDimensionsForMediaSize(origW, origH) : null;

      updateNode(
        nodeId,
        (prev) => {
          const preservedSource = prev.data.mediaSource ?? resolveNodeMediaSource(prev) ?? 'generated';
          const hasBackup = Boolean(prev.data.originalImageUrl || prev.data.originalImageAssetId);
          return {
            ...prev,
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
              mediaSource: preservedSource,
              imageUrl: hasBackup ? finalUrl : prev.data.imageUrl,
              imageAssetId: hasBackup ? prev.data.originalImageAssetId : prev.data.imageAssetId,
              naturalWidth: origW,
              naturalHeight: origH,
              aspectRatio: dims?.aspectRatio ?? prev.data.aspectRatio,
              originalImageUrl: undefined,
              originalImageAssetId: undefined,
              originalNaturalWidth: undefined,
              originalNaturalHeight: undefined,
              imageEdits: { filter: 'none', rotation: 0, flipH: false, flipV: false },
            },
          };
        },
        { historyLabel: '还原原图' }
      );
      showToast('已还原为原图');
    },
    [nodes, updateNode, showToast]
  );

  const editingTextNode = editingTextNodeId
    ? nodes.find((n) => n.id === editingTextNodeId) ?? null
    : null;

  const editingImageNode = editingImageNodeId
    ? nodes.find((n) => n.id === editingImageNodeId) ?? null
    : null;

  const visibleSortedNodes = useMemo(() => {
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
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
    return nodes
      .filter((n) => !hiddenNodeIds.has(n.id))
      .sort((a, b) => {
        const aScore = (a.type === 'container' ? 0 : 1000) + getDepth(a.id);
        const bScore = (b.type === 'container' ? 0 : 1000) + getDepth(b.id);
        return aScore - bScore;
      });
  }, [nodes, hiddenNodeIds]);

  const visibleContainerNodes = useMemo(
    () => visibleSortedNodes.filter((n) => n.type === 'container'),
    [visibleSortedNodes]
  );

  const visibleRegularNodes = useMemo(
    () => visibleSortedNodes.filter((n) => n.type !== 'container'),
    [visibleSortedNodes]
  );

  const containerSummaries = useMemo(() => {
    const map = new Map<string, ContainerChildSummary>();
    for (const n of nodes) {
      if (n.type === 'container') {
        map.set(n.id, {
          total: 0,
          image: 0,
          video: 0,
          text: 0,
          annotation: 0,
          container: 0,
        });
      }
    }
    for (const n of nodes) {
      if (!n.parentId) continue;
      const summary = map.get(n.parentId);
      if (!summary) continue;
      summary.total += 1;
      summary[n.type] += 1;
    }
    return map;
  }, [nodes]);

  const alignableNodeCount = useMemo(() => {
    if (selectedNodeIds.length < 2) return 0;
    const selectedSet = new Set(selectedNodeIds);
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    let count = 0;
    for (const n of nodes) {
      if (!selectedSet.has(n.id)) continue;
      let pId = n.parentId;
      let hasSelectedAncestor = false;
      const seen = new Set<string>();
      while (pId && !seen.has(pId)) {
        if (selectedSet.has(pId)) {
          hasSelectedAncestor = true;
          break;
        }
        seen.add(pId);
        pId = nodeMap.get(pId)?.parentId;
      }
      if (!hasSelectedAncestor) count++;
    }
    return count;
  }, [nodes, selectedNodeIds]);

  const multiSelectionBounds = useMemo(() => {
    if (selectedNodeIds.length <= 1) return null;
    const idSet = new Set(selectedNodeIds);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let count = 0;
    for (const n of nodes) {
      if (!idSet.has(n.id) || hiddenNodeIds.has(n.id)) continue;
      count++;
      const wing = getNodeHorizontalWingOffset(n);
      minX = Math.min(minX, n.x - wing);
      minY = Math.min(minY, n.type === 'container' || n.type === 'annotation' ? n.y : n.y - 26);
      maxX = Math.max(maxX, n.x + n.width + wing);
      maxY = Math.max(maxY, n.y + n.height);
    }
    if (count <= 1) return null;
    const pad = 12;
    return {
      x: minX - pad,
      y: minY - pad,
      width: maxX - minX + pad * 2,
      height: maxY - minY + pad * 2,
    };
  }, [nodes, selectedNodeIds, hiddenNodeIds]);

  const isSelectedUploadedMedia =
    selectedNode != null &&
    (selectedNode.type === 'image' || selectedNode.type === 'video') &&
    resolveNodeMediaSource(selectedNode) === 'uploaded';

  const disableSelectionClass =
    isPanning || isDraggingNode || resizingNodeId || dragConnection || marqueeBox
      ? 'select-none'
      : '';
  const cursorClass = isPanning
    ? 'cursor-grabbing'
    : isSpacePressed || toolMode === 'pan'
    ? 'cursor-grab'
    : marqueeBox
    ? 'cursor-crosshair'
    : 'cursor-default';

  return (
    <div
      ref={containerRef}
      onPointerDown={handleStagePointerDown}
      onDoubleClick={handleStageDoubleClick}
      onDragEnter={handleStageDragEnter}
      onDragOver={handleStageDragOver}
      onDragLeave={handleStageDragLeave}
      onDrop={handleStageDrop}
      className={`relative w-screen h-screen overflow-hidden bg-[#08080A] ${disableSelectionClass} ${cursorClass}`}
    >
      {/* Dual-Scale Obsidian Dot Grid Layer */}
      <CanvasGrid viewport={viewport} />

      {/* Plane 1: World-Coordinate Group / Container Nodes Layer (Below Edges) */}
      <div
        style={{
          transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.k})`,
          transformOrigin: '0 0',
        }}
        className="absolute inset-0 z-[1] pointer-events-none"
      >
        <div className="pointer-events-auto">
          {visibleContainerNodes.map((node) => (
            <CanvasNodeComponent
              key={node.id}
              node={node}
              isSelected={selectedNodeIds.includes(node.id)}
              isMultiSelected={selectedNodeIds.length > 1 && selectedNodeIds.includes(node.id)}
              isResizing={resizingNodeId === node.id}
              isDropTarget={dropTargetContainerId === node.id}
              isConnectionTarget={false}
              viewportScale={viewport.k}
              childSummary={containerSummaries.get(node.id)}
              tagCatalog={tagCatalog}
              onNodePointerDown={handleNodePointerDown}
              onStartContainerResize={handleContainerResizePointerDown}
              onStartConnection={handleStartConnection}
              onQuickDragMenu={handleQuickDragMenu}
              onUpdateNode={updateNode}
              onToggleCollapse={toggleGroupCollapse}
              onOpenTextEditor={(id) => {
                textEditBeforeSnapshotRef.current = captureSnapshot();
                setEditingTextNodeId(id);
              }}
              onFocusNode={focusNode}
            />
          ))}
        </div>
      </div>

      {/* Plane 2: Adaptive Cubic Bézier Edges Layer (Above Containers z-[1], Below Regular Nodes z-[10]) */}
      <CanvasEdges
        viewport={viewport}
        containerSize={containerSize}
        nodes={nodes}
        edges={edges}
        hiddenNodeIds={hiddenNodeIds}
        selectedNodeIds={selectedNodeIds}
        selectedEdgeId={selectedEdgeId}
        dragConnection={dragConnection}
        onSelectEdge={(edgeId) => {
          setSelectedEdgeId(edgeId);
          setSelectedNodeIds([]);
        }}
        onCutEdge={cutEdge}
      />

      {/* Plane 3: World-Coordinate Regular Nodes Layer (Image / Video / Text / Annotation) */}
      <div
        style={{
          transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.k})`,
          transformOrigin: '0 0',
        }}
        className="absolute inset-0 z-[10] pointer-events-none"
      >
        {/* Multi-Selection Unified Architectural Bounding Frame */}
        {multiSelectionBounds && (
          <div
            style={{
              left: multiSelectionBounds.x,
              top: multiSelectionBounds.y,
              width: multiSelectionBounds.width,
              height: multiSelectionBounds.height,
            }}
            className="absolute border border-dashed border-[#5E8BFF]/60 bg-[#5E8BFF]/[0.03] rounded-[16px] pointer-events-none"
          >
            <span className="absolute -top-1 -left-1 w-2 h-2 rounded-[2px] bg-[#08080A] border-[1.5px] border-[#7AA2FF]" />
            <span className="absolute -top-1 -right-1 w-2 h-2 rounded-[2px] bg-[#08080A] border-[1.5px] border-[#7AA2FF]" />
            <span className="absolute -bottom-1 -left-1 w-2 h-2 rounded-[2px] bg-[#08080A] border-[1.5px] border-[#7AA2FF]" />
            <span className="absolute -bottom-1 -right-1 w-2 h-2 rounded-[2px] bg-[#08080A] border-[1.5px] border-[#7AA2FF]" />
          </div>
        )}

        <div className="pointer-events-auto">
          {visibleRegularNodes.map((node) => (
            <CanvasNodeComponent
              key={node.id}
              node={node}
              isSelected={selectedNodeIds.includes(node.id)}
              isMultiSelected={selectedNodeIds.length > 1 && selectedNodeIds.includes(node.id)}
              isResizing={resizingNodeId === node.id}
              isDropTarget={false}
              isConnectionTarget={
                dragConnection?.direction !== 'incoming' &&
                dragConnection?.snapTargetId === node.id
              }
              isConnectionSource={
                dragConnection?.direction === 'incoming' &&
                dragConnection?.snapTargetId === node.id
              }
              isVideoPlaying={playingVideoIds.has(node.id)}
              isGroupExpanded={expandedGroupNodeId === node.id}
              viewportScale={viewport.k}
              tagCatalog={tagCatalog}
              onNodePointerDown={handleNodePointerDown}
              onStartContainerResize={handleContainerResizePointerDown}
              onStartConnection={handleStartConnection}
              onQuickDragMenu={handleQuickDragMenu}
              onQuickInputMenu={handleQuickInputMenu}
              onUpdateNode={updateNode}
              onSelectImageGroupIndex={selectImageGroupIndex}
              onSelectVideoGroupIndex={selectVideoGroupIndex}
              onToggleImageGroupExpand={(id, expanded) => {
                if (expanded) {
                  setSelectedNodeId(id);
                  setSelectedEdgeId(null);
                  setExpandedGroupNodeId(id);
                } else {
                  setExpandedGroupNodeId((prev) => (prev === id ? null : prev));
                }
              }}
              onSplitImageGroupItem={(id, itemIdx) => {
                const createdId = splitImageGroupItem(id, itemIdx);
                if (createdId) {
                  showToast(`已将第 ${itemIdx + 1} 张拆出为独立图片节点`);
                }
              }}
              onUnpackImageGroup={(id) => {
                const createdIds = unpackImageGroup(id);
                setExpandedGroupNodeId(null);
                if (createdIds.length > 0) {
                  showToast(`已拆分为 ${createdIds.length} 个独立图片节点`);
                }
              }}
              onSplitVideoGroupItem={(id, itemIdx) => {
                const createdId = splitVideoGroupItem(id, itemIdx);
                if (createdId) {
                  showToast(`已将第 ${itemIdx + 1} 个视频拆出为独立节点`);
                }
              }}
              onUnpackVideoGroup={(id) => {
                const createdIds = unpackVideoGroup(id);
                setExpandedGroupNodeId(null);
                if (createdIds.length > 0) {
                  showToast(`已拆分为 ${createdIds.length} 个独立视频节点`);
                }
              }}
              onInlineEditStart={() => {
                inlineEditBeforeSnapshotRef.current = captureSnapshot();
              }}
              onInlineEditCommit={(didChange, label) => {
                if (didChange && inlineEditBeforeSnapshotRef.current) {
                  commitSnapshot(inlineEditBeforeSnapshotRef.current, label);
                }
                inlineEditBeforeSnapshotRef.current = null;
              }}
              onToggleVideoPlay={toggleVideoPlay}
              onOpenTextEditor={(id) => {
                textEditBeforeSnapshotRef.current = captureSnapshot();
                setEditingTextNodeId(id);
              }}
              onFocusNode={focusNode}
            />
          ))}
        </div>
      </div>

      {/* Plane 4: Figma-Style Smart Alignment Guides & Equal-Spacing Rulers */}
      <SmartGuidesOverlay
        viewport={viewport}
        lines={activeSmartGuides.lines}
        spacings={activeSmartGuides.spacings}
      />

      {/* Screen-Space Dashed Rectangular Marquee Selection Box */}
      {marqueeBox && (
        <div
          style={{
            left: marqueeBox.left,
            top: marqueeBox.top,
            width: marqueeBox.width,
            height: marqueeBox.height,
          }}
          className="absolute z-20 pointer-events-none border border-[#5E8BFF]/90 bg-[#5E8BFF]/[0.08] rounded-[4px]"
        />
      )}

      {/* Centered Double-Click Prompt when Canvas is Empty */}
      <AnimatePresence>
        {nodes.length === 0 && !isFileDragOver && (
          <EmptyCanvasPrompt key="empty-canvas-prompt" />
        )}
      </AnimatePresence>

      {/* Drag-and-Drop Local Media Overlay */}
      <AnimatePresence>
        {isFileDragOver && (
          <motion.div
            key="file-drop-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className="fixed inset-4 z-50 pointer-events-none rounded-[18px] border border-dashed border-[#5E8BFF]/75 bg-[#08080A]/65 backdrop-blur-[3px] flex flex-col items-center justify-center gap-2.5"
          >
            <div className="w-11 h-11 rounded-[12px] bg-[#5E8BFF]/16 border border-[#5E8BFF]/40 flex items-center justify-center text-[#93B4FF]">
              <Upload className="w-5 h-5" />
            </div>
            <div className="text-sm font-medium text-zinc-100">松开鼠标即可在当前位置创建媒体节点</div>
            <div className="text-xs text-zinc-400">支持本地图片与视频文件批量拖入</div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top-Center Floating Bulk Action Bar (when 2+ nodes selected) */}
      <AnimatePresence>
        {selectedNodeIds.length > 1 && !editingTextNodeId && !editingImageNodeId && (
          <motion.div
            key="bulk-action-bar"
            data-no-drag="true"
            initial={{ opacity: 0, y: -8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed top-4 left-1/2 -translate-x-1/2 z-30 h-10 flex items-center gap-0.5 p-1 rounded-[12px] obsidian-chrome border-[#5E8BFF]/35 select-none"
          >
            <span className="px-2.5 text-xs font-medium text-zinc-100 font-mono-tabular whitespace-nowrap">
              已选 {selectedNodeIds.length} 个节点
            </span>
            <span className="w-px h-4 bg-white/[0.08] mx-0.5" aria-hidden="true" />
            <button
              type="button"
              data-tooltip="将所选节点编组为容器"
              data-tooltip-side="bottom"
              onClick={() => {
                const created = createGroupFromSelection(selectedNodeIds);
                if (created) {
                  showToast(`已创建分组「${created.title}」`);
                }
              }}
              className="h-8 px-2.5 rounded-[8px] hover:bg-[#5E8BFF]/18 text-xs font-medium text-[#93B4FF] hover:text-[#B3CAFF] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Frame className="w-3.5 h-3.5" />
              <span>编组</span>
            </button>
            <button
              type="button"
              data-tooltip="批量复制所选节点"
              data-tooltip-side="bottom"
              onClick={() => {
                const count = selectedNodeIds.length;
                duplicateNodes(selectedNodeIds);
                showToast(`已复制 ${count} 个节点`);
              }}
              className="h-8 px-2.5 rounded-[8px] hover:bg-white/[0.08] text-xs font-medium text-zinc-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5 text-zinc-400" />
              <span>复制</span>
            </button>
            <button
              type="button"
              data-tooltip="批量删除所选节点"
              data-tooltip-side="bottom"
              onClick={() => {
                const count = selectedNodeIds.length;
                deleteNodes(selectedNodeIds);
                showToast(`已删除 ${count} 个节点`);
              }}
              className="h-8 px-2.5 rounded-[8px] hover:bg-rose-500/18 text-xs font-medium text-rose-400 hover:text-rose-300 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>删除</span>
            </button>
            <span className="w-px h-4 bg-white/[0.08] mx-0.5" aria-hidden="true" />
            <button
              type="button"
              data-tooltip="取消选中"
              data-tooltip-side="bottom"
              aria-label="取消选中"
              onClick={() => setSelectedNodeIds([])}
              className="w-8 h-8 rounded-[8px] hover:bg-white/[0.08] text-zinc-400 hover:text-zinc-100 flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Multi-Selection Alignment Toolbar */}
      <AnimatePresence>
        {selectedNodeIds.length > 1 && !editingTextNodeId && !editingImageNodeId && (
          <AlignmentToolbar
            key="alignment-toolbar"
            disabled={alignableNodeCount < 2}
            onAlign={(alignment) => {
              const label = alignNodes(selectedNodeIds, alignment);
              if (label) showToast(`已${label}`);
            }}
          />
        )}
      </AnimatePresence>

      {/* Top-Level Floating Action Bar Above Single Selected Node */}
      {selectedNode &&
        expandedGroupNodeId !== selectedNode.id &&
        !editingTextNodeId &&
        !editingImageNodeId && (
          <NodeFloatingToolbar
            node={selectedNode}
            viewport={viewport}
            tagCatalog={tagCatalog}
            isVideoPlaying={playingVideoIds.has(selectedNode.id)}
            isVideoDownloading={downloadingVideoIds.has(selectedNode.id)}
            onToggleVideoPlay={toggleVideoPlay}
            onDownloadVideo={handleDownloadVideo}
            onUpdateNode={updateNode}
            onToggleNodeTag={toggleNodeTag}
            onDeleteNode={deleteNode}
            onDuplicateNode={duplicateNode}
            onToggleCollapse={toggleGroupCollapse}
            onUngroup={(id) => {
              ungroupContainer(id);
              showToast('已解散分组');
            }}
            onOpenTextEditor={(id) => {
              textEditBeforeSnapshotRef.current = captureSnapshot();
              setEditingTextNodeId(id);
            }}
            onOpenImageEditor={(id) => setEditingImageNodeId(id)}
            onExpandImageGroup={(id) => {
              setSelectedNodeId(id);
              setSelectedEdgeId(null);
              setExpandedGroupNodeId(id);
            }}
          />
        )}

      {/* Floating Prompt Composer Below Single AI-Generative (or Empty) Selected Node */}
      <AnimatePresence>
        {selectedNode &&
          expandedGroupNodeId !== selectedNode.id &&
          selectedNode.type !== 'container' &&
          selectedNode.type !== 'annotation' &&
          !isSelectedUploadedMedia &&
          !editingTextNodeId &&
          !editingImageNodeId && (
            <PromptComposerDock
              key={selectedNode.id}
              selectedNode={selectedNode}
              allNodes={nodes}
              edges={edges}
              viewport={viewport}
              containerSize={containerSize}
              onUpdateNode={updateNode}
              onConnectEdge={connectEdge}
              onCutEdge={cutEdge}
              onUploadReferenceFiles={handleUploadReferenceFiles}
              onGenerate={generateForNode}
            />
          )}
      </AnimatePresence>

      {/* Contextual Creation Menus (Double-click Canvas & Drag-out Edge) */}
      <AnimatePresence>
        {contextMenu && (
          <ContextMenus
            key="context-menus"
            menu={contextMenu}
            sourceNodeType={
              contextMenu.kind === 'drag-out'
                ? nodes.find((n) => n.id === contextMenu.sourceId)?.type
                : undefined
            }
            targetNodeType={
              contextMenu.kind === 'drag-in'
                ? nodes.find((n) => n.id === contextMenu.targetId)?.type
                : undefined
            }
            viewportSize={containerSize}
            onClose={() => setContextMenu(null)}
            onCreateNode={handleCreateNodeFromMenu}
            onUploadAssetAt={handleUploadAssetAt}
            onUploadReferences={handleUploadReferenceFiles}
          />
        )}
      </AnimatePresence>

      {/* Empty Filter Recovery Notice */}
      <AnimatePresence>
        {activeTagFilters.length > 0 && visibleSortedNodes.length === 0 && (
          <motion.div
            key="empty-filter-notice"
            data-no-drag="true"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 flex items-center gap-3 px-4 py-2.5 rounded-[12px] obsidian-popover select-none"
          >
            <Tag className="w-4 h-4 text-zinc-400 shrink-0" />
            <span className="text-xs text-zinc-300 whitespace-nowrap">
              当前标签筛选下暂无匹配节点
            </span>
            <button
              type="button"
              onClick={clearTagFilters}
              className="h-7 px-3 rounded-[7px] bg-[#5E8BFF]/18 hover:bg-[#5E8BFF]/28 border border-[#5E8BFF]/35 text-xs font-medium text-[#9DBBFF] transition-colors cursor-pointer whitespace-nowrap"
            >
              清除筛选
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Collapsible Corner MiniMap for Quick Spatial Navigation */}
      <AnimatePresence>
        {showMiniMap && (
          <CanvasMiniMap
            key="canvas-minimap"
            viewport={viewport}
            nodes={nodes}
            edges={edges}
            hiddenNodeIds={hiddenNodeIds}
            selectedNodeIds={selectedNodeIds}
            containerSize={containerSize}
            onNavigateViewport={setViewportPosition}
          />
        )}
      </AnimatePresence>

      {/* Floating Workspace Toolbar */}
      <CanvasToolbar
        viewport={viewport}
        nodes={nodes}
        snapToGrid={snapToGrid}
        toolMode={toolMode}
        isSpacePressed={isSpacePressed}
        showMiniMap={showMiniMap}
        tagCatalog={tagCatalog}
        activeTagFilters={activeTagFilters}
        tagFilterMode={tagFilterMode}
        selectedNodeCount={selectedNodeIds.length}
        onToggleSnapToGrid={toggleSnapToGrid}
        onToggleMiniMap={() => setShowMiniMap((v) => !v)}
        onZoomStep={(k) => setZoomStep(k, containerSize.width / 2, containerSize.height / 2)}
        onFitView={() => fitToView(containerSize.width, containerSize.height)}
        onExportJson={() => {
          exportJson();
          showToast('已导出画布 JSON 文件');
        }}
        onImportJson={(txt) => {
          const ok = importJson(txt);
          showToast(ok ? '已成功导入画布配置' : 'JSON 格式无效，导入失败');
        }}
        onResetCanvas={() => {
          resetToDefault(containerSize.width, containerSize.height);
          showToast('已清空为空白画布');
        }}
        onToggleTagFilter={toggleTagFilter}
        onClearTagFilters={clearTagFilters}
        onChangeTagFilterMode={setTagFilterMode}
        onCreateTag={(name, color, applyToSelected) => {
          const created = createOrUpdateTag(name, color);
          if (!created) return;
          if (applyToSelected && selectedNodeIds.length > 0) {
            const updatedCount = assignTagToNodes(selectedNodeIds, created.name, created.color);
            showToast(
              updatedCount > 0
                ? `已创建标签「${created.name}」并应用至 ${updatedCount} 个节点`
                : `已创建标签「${created.name}」`
            );
          } else {
            showToast(`已创建标签「${created.name}」`);
          }
        }}
        onUpdateTagColor={updateTagColor}
        onDeleteTag={(tagName) => {
          deleteTagFromCatalog(tagName);
          showToast(`已删除标签「${tagName}」`);
        }}
        onAssignTagToSelected={(tagName) => {
          if (selectedNodeIds.length === 0) return;
          const updatedCount = assignTagToNodes(selectedNodeIds, tagName);
          if (updatedCount > 0) {
            showToast(`已为 ${updatedCount} 个节点添加标签「${tagName}」`);
          } else {
            showToast(`所选节点均已包含标签「${tagName}」`);
          }
        }}
        onChangeToolMode={setToolMode}
        onOpenShortcuts={() => setShowShortcutsModal(true)}
      />

      {/* Fullscreen Rich Text Modal for Double-clicked Text Node */}
      <AnimatePresence>
        {editingTextNode && (
          <RichTextModal
            key={`rich-text-${editingTextNode.id}`}
            node={editingTextNode}
            onSave={(id, textContent, richHtml) => {
              updateNode(
                id,
                (prev) => ({
                  ...prev,
                  status: textContent ? 'ready' : 'idle',
                  data: { ...prev.data, textContent, richHtml },
                }),
                { recordHistory: false }
              );
            }}
            onClose={() => {
              if (textEditBeforeSnapshotRef.current) {
                commitSnapshot(textEditBeforeSnapshotRef.current, '编辑文本');
                textEditBeforeSnapshotRef.current = null;
              }
              setEditingTextNodeId(null);
            }}
          />
        )}
      </AnimatePresence>

      {/* Image Editor Modal */}
      <AnimatePresence>
        {editingImageNode && editingImageNode.type === 'image' && (
          <ImageEditorModal
            key={`image-editor-${editingImageNode.id}`}
            node={editingImageNode}
            onClose={() => setEditingImageNodeId(null)}
            onApplyEdit={handleApplyImageEdit}
            onRestoreOriginal={handleRestoreOriginalImage}
          />
        )}
      </AnimatePresence>

      {/* Keyboard Shortcuts Reference Modal */}
      <AnimatePresence>
        {showShortcutsModal && (
          <ShortcutsModal
            key="shortcuts-modal"
            onClose={() => setShowShortcutsModal(false)}
          />
        )}
      </AnimatePresence>

      {/* Minimal Architectural Toast Notification */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            key="toast-notification"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14 }}
            className={`fixed left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-[10px] obsidian-popover text-xs font-medium text-zinc-100 pointer-events-none whitespace-nowrap ${
              selectedNodeIds.length > 1 ? 'top-[112px]' : 'top-16'
            }`}
          >
            {toastMessage}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function App() {
  const [registry, setRegistry] = useState<CanvasRegistryState>(() => loadOrInitCanvasRegistry());
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  useEffect(() => {
    saveCanvasRegistry(registry);
  }, [registry]);

  const allCanvasIds = useMemo(
    () => registry.canvases.map((canvas) => canvas.id),
    [registry.canvases]
  );

  const handleCreateCanvas = useCallback(() => {
    const nextMeta = createEmptyCanvasMeta();
    setRegistry((prev) => ({
      ...prev,
      activeCanvasId: nextMeta.id,
      canvases: [...prev.canvases, nextMeta],
    }));
  }, []);

  const handleSelectCanvas = useCallback((canvasId: string) => {
    setRegistry((prev) => {
      if (prev.activeCanvasId === canvasId) return prev;
      if (!prev.canvases.some((canvas) => canvas.id === canvasId)) return prev;
      return {
        ...prev,
        activeCanvasId: canvasId,
      };
    });
  }, []);

  const handleRenameCanvas = useCallback((canvasId: string, nextTitle: string) => {
    const trimmed = nextTitle.trim();
    setRegistry((prev) => {
      let changed = false;
      const canvases = prev.canvases.map((canvas) => {
        if (canvas.id !== canvasId) return canvas;
        if (trimmed) {
          if (canvas.isCustomTitle && canvas.title === trimmed) return canvas;
          changed = true;
          return {
            ...canvas,
            title: trimmed,
            isCustomTitle: true,
            updatedAt: Date.now(),
          };
        }
        const snapshot = loadCanvasSnapshotRaw(canvasId);
        const autoTitle = snapshot ? deriveCanvasTitle(snapshot.nodes) : DEFAULT_CANVAS_TITLE;
        if (!canvas.isCustomTitle && canvas.title === autoTitle) return canvas;
        changed = true;
        return {
          ...canvas,
          title: autoTitle,
          isCustomTitle: false,
          updatedAt: Date.now(),
        };
      });
      return changed ? { ...prev, canvases } : prev;
    });
  }, []);

  const handleDeleteCanvas = useCallback((canvasId: string) => {
    deleteCanvasSnapshotRaw(canvasId);
    setRegistry((prev) => {
      const idx = prev.canvases.findIndex((canvas) => canvas.id === canvasId);
      if (idx === -1) return prev;

      const remaining = prev.canvases.filter((canvas) => canvas.id !== canvasId);
      if (remaining.length === 0) {
        const fresh = createEmptyCanvasMeta();
        return {
          ...prev,
          activeCanvasId: fresh.id,
          canvases: [fresh],
        };
      }

      const nextActiveId =
        prev.activeCanvasId === canvasId
          ? remaining[Math.min(idx, remaining.length - 1)].id
          : prev.activeCanvasId;

      return {
        ...prev,
        activeCanvasId: nextActiveId,
        canvases: remaining,
      };
    });
  }, []);

  const handleSummaryChange = useCallback((summary: CanvasSummaryPayload) => {
    setRegistry((prev) => {
      let changed = false;
      const canvases = prev.canvases.map((canvas) => {
        if (canvas.id !== summary.canvasId) return canvas;
        const nextTitle = canvas.isCustomTitle ? canvas.title : summary.derivedTitle;
        if (
          canvas.nodeCount === summary.nodeCount &&
          canvas.edgeCount === summary.edgeCount &&
          canvas.title === nextTitle
        ) {
          return canvas;
        }
        changed = true;
        return {
          ...canvas,
          title: nextTitle,
          nodeCount: summary.nodeCount,
          edgeCount: summary.edgeCount,
          updatedAt: Date.now(),
        };
      });
      return changed ? { ...prev, canvases } : prev;
    });
  }, []);

  return (
    <>
      <CanvasWorkspace
        key={registry.activeCanvasId}
        canvasId={registry.activeCanvasId}
        allCanvasIds={allCanvasIds}
        onSummaryChange={handleSummaryChange}
      />
      <CanvasSidebar
        isOpen={isSidebarOpen}
        canvases={registry.canvases}
        activeCanvasId={registry.activeCanvasId}
        onToggleOpen={() => setIsSidebarOpen((open) => !open)}
        onClose={() => setIsSidebarOpen(false)}
        onCreateCanvas={handleCreateCanvas}
        onSelectCanvas={handleSelectCanvas}
        onRenameCanvas={handleRenameCanvas}
        onDeleteCanvas={handleDeleteCanvas}
      />
      {/* Global Minimalist Dark Hover Tooltip Portal */}
      <GlobalTooltipLayer />
    </>
  );
}

