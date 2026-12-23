import React, { useMemo, useRef } from 'react';
import { motion } from 'motion/react';
import { getAnnotationColorPreset } from '../data/presets';
import { CanvasEdge, CanvasNode, ViewportState } from '../types/canvas';

interface CanvasMiniMapProps {
  viewport: ViewportState;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  hiddenNodeIds: Set<string>;
  selectedNodeIds: string[];
  containerSize: { width: number; height: number };
  onNavigateViewport: (x: number, y: number) => void;
}

interface WorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const MAP_WIDTH = 196;
const MAP_HEIGHT = 124;
const MAP_PADDING = 10;

export const CanvasMiniMap: React.FC<CanvasMiniMapProps> = ({
  viewport,
  nodes,
  edges,
  hiddenNodeIds,
  selectedNodeIds,
  containerSize,
  onNavigateViewport,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const frozenBoundsRef = useRef<WorldBounds | null>(null);

  const viewWorldRect = useMemo(() => {
    const left = (0 - viewport.x) / viewport.k;
    const top = (0 - viewport.y) / viewport.k;
    const width = containerSize.width / viewport.k;
    const height = containerSize.height / viewport.k;
    return {
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
    };
  }, [viewport, containerSize]);

  const liveBounds = useMemo<WorldBounds>(() => {
    let minX = viewWorldRect.left;
    let minY = viewWorldRect.top;
    let maxX = viewWorldRect.right;
    let maxY = viewWorldRect.bottom;

    for (const n of nodes) {
      if (hiddenNodeIds.has(n.id)) continue;
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.width);
      maxY = Math.max(maxY, n.y + n.height);
    }

    const margin = 220;
    return {
      minX: minX - margin,
      minY: minY - margin,
      maxX: maxX + margin,
      maxY: maxY + margin,
    };
  }, [nodes, hiddenNodeIds, viewWorldRect]);

  const computeTransform = (bounds: WorldBounds) => {
    const usableW = MAP_WIDTH - MAP_PADDING * 2;
    const usableH = MAP_HEIGHT - MAP_PADDING * 2;
    const boundsW = Math.max(400, bounds.maxX - bounds.minX);
    const boundsH = Math.max(300, bounds.maxY - bounds.minY);
    const scale = Math.min(usableW / boundsW, usableH / boundsH);
    const offsetX = MAP_PADDING + (usableW - boundsW * scale) / 2;
    const offsetY = MAP_PADDING + (usableH - boundsH * scale) / 2;
    return { scale, offsetX, offsetY, bounds };
  };

  const activeBounds = frozenBoundsRef.current ?? liveBounds;
  const { scale, offsetX, offsetY, bounds } = computeTransform(activeBounds);

  const toMapX = (wx: number) => offsetX + (wx - bounds.minX) * scale;
  const toMapY = (wy: number) => offsetY + (wy - bounds.minY) * scale;

  const toWorldPoint = (
    clientX: number,
    clientY: number,
    lockedTransform: ReturnType<typeof computeTransform>
  ) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    return {
      x: lockedTransform.bounds.minX + (mx - lockedTransform.offsetX) / lockedTransform.scale,
      y: lockedTransform.bounds.minY + (my - lockedTransform.offsetY) / lockedTransform.scale,
    };
  };

  const visibleNodes = useMemo(
    () =>
      nodes
        .filter((n) => !hiddenNodeIds.has(n.id))
        .sort((a, b) => (a.type === 'container' ? -1 : 0) - (b.type === 'container' ? -1 : 0)),
    [nodes, hiddenNodeIds]
  );

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const selectedIdSet = useMemo(() => new Set(selectedNodeIds), [selectedNodeIds]);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();

    const lockedBounds = { ...liveBounds };
    frozenBoundsRef.current = lockedBounds;
    const lockedTransform = computeTransform(lockedBounds);

    const startWorld = toWorldPoint(e.clientX, e.clientY, lockedTransform);
    const insideViewport =
      startWorld.x >= viewWorldRect.left &&
      startWorld.x <= viewWorldRect.right &&
      startWorld.y >= viewWorldRect.top &&
      startWorld.y <= viewWorldRect.bottom;

    const viewCenterX = viewWorldRect.left + viewWorldRect.width / 2;
    const viewCenterY = viewWorldRect.top + viewWorldRect.height / 2;
    const grabOffsetX = insideViewport ? startWorld.x - viewCenterX : 0;
    const grabOffsetY = insideViewport ? startWorld.y - viewCenterY : 0;

    const panToWorldPoint = (wx: number, wy: number) => {
      const targetCenterX = wx - grabOffsetX;
      const targetCenterY = wy - grabOffsetY;
      const nextX = containerSize.width / 2 - targetCenterX * viewport.k;
      const nextY = containerSize.height / 2 - targetCenterY * viewport.k;
      onNavigateViewport(nextX, nextY);
    };

    if (!insideViewport) {
      panToWorldPoint(startWorld.x, startWorld.y);
    }

    const handleMove = (moveEvt: PointerEvent) => {
      const worldPt = toWorldPoint(moveEvt.clientX, moveEvt.clientY, lockedTransform);
      panToWorldPoint(worldPt.x, worldPt.y);
    };

    const handleUp = () => {
      frozenBoundsRef.current = null;
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  const vpX = toMapX(viewWorldRect.left);
  const vpY = toMapY(viewWorldRect.top);
  const vpW = Math.max(8, viewWorldRect.width * scale);
  const vpH = Math.max(8, viewWorldRect.height * scale);

  return (
    <motion.div
      data-no-drag="true"
      initial={{ opacity: 0, y: 8, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 8, scale: 0.96 }}
      transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed bottom-[64px] right-4 z-30 rounded-[12px] obsidian-chrome overflow-hidden select-none"
      style={{ width: MAP_WIDTH, height: MAP_HEIGHT }}
      data-tooltip="小地图：点击或拖拽快速定位画布"
      data-tooltip-side="top"
    >
      <svg
        ref={svgRef}
        width={MAP_WIDTH}
        height={MAP_HEIGHT}
        onPointerDown={handlePointerDown}
        className="block w-full h-full cursor-crosshair"
      >
        {/* Subtle edge lines */}
        {edges.map((edge) => {
          const src = nodeMap.get(edge.sourceId);
          const tgt = nodeMap.get(edge.targetId);
          if (!src || !tgt || hiddenNodeIds.has(src.id) || hiddenNodeIds.has(tgt.id)) return null;
          const x1 = toMapX(src.x + src.width);
          const y1 = toMapY(src.y + src.height / 2);
          const x2 = toMapX(tgt.x);
          const y2 = toMapY(tgt.y + tgt.height / 2);
          return (
            <line
              key={edge.id}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke="rgba(255,255,255,0.2)"
              strokeWidth={1}
            />
          );
        })}

        {/* Node footprints */}
        {visibleNodes.map((node) => {
          const nx = toMapX(node.x);
          const ny = toMapY(node.y);
          const nw = Math.max(4, node.width * scale);
          const nh = Math.max(4, node.height * scale);
          const isSelected = selectedIdSet.has(node.id);
          const isExpandedContainer = node.type === 'container' && !node.data.collapsed;
          const isAnnotation = node.type === 'annotation';
          const annotationPreset = isAnnotation
            ? getAnnotationColorPreset(node.data.noteColor)
            : null;
          const fill = isExpandedContainer
            ? isSelected
              ? 'rgba(94, 139, 255, 0.16)'
              : 'rgba(255, 255, 255, 0.035)'
            : isAnnotation && annotationPreset
            ? annotationPreset.minimapFill
            : isSelected
            ? 'rgba(94, 139, 255, 0.72)'
            : node.type === 'container'
            ? 'rgba(122, 162, 255, 0.3)'
            : node.type === 'image'
            ? 'rgba(212, 212, 216, 0.38)'
            : node.type === 'video'
            ? 'rgba(161, 161, 170, 0.34)'
            : 'rgba(113, 113, 122, 0.44)';
          return (
            <rect
              key={node.id}
              x={nx}
              y={ny}
              width={nw}
              height={nh}
              rx={2}
              fill={fill}
              stroke={
                isSelected
                  ? '#7AA2FF'
                  : annotationPreset
                  ? annotationPreset.minimapStroke
                  : isExpandedContainer
                  ? 'rgba(255,255,255,0.24)'
                  : 'rgba(255,255,255,0.16)'
              }
              strokeDasharray={isExpandedContainer ? '2 2' : undefined}
              strokeWidth={isSelected ? 1.15 : 0.6}
            />
          );
        })}

        {/* Current visible viewport frame */}
        <rect
          x={vpX}
          y={vpY}
          width={vpW}
          height={vpH}
          rx={2.5}
          fill="rgba(94, 139, 255, 0.09)"
          stroke="rgba(122, 162, 255, 0.85)"
          strokeWidth={1.15}
          className="cursor-grab active:cursor-grabbing"
        />
      </svg>
    </motion.div>
  );
};
