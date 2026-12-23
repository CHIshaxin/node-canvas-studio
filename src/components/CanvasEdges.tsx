import React, { useState } from 'react';
import { Scissors } from 'lucide-react';
import { getNodeHorizontalWingOffset } from '../data/presets';
import { getTopmostCollapsedAncestor } from '../hooks/useCanvasState';
import { CanvasEdge, CanvasNode, DragConnectionState, ViewportState } from '../types/canvas';

interface CanvasEdgesProps {
  viewport: ViewportState;
  containerSize: { width: number; height: number };
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  hiddenNodeIds: Set<string>;
  selectedNodeIds: string[];
  selectedEdgeId: string | null;
  dragConnection: DragConnectionState | null;
  onSelectEdge: (edgeId: string) => void;
  onCutEdge: (edgeId: string) => void;
}

/**
 * Computes an adaptive cubic Bézier path and its exact t=0.5 midpoint.
 * Dynamically scales handle tension with distance and sweeps gracefully
 * when the target lies to the left of (or tightly stacked near) the source.
 */
function computeAdaptiveBezier(x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);

  let cx1: number;
  let cy1: number;
  let cx2: number;
  let cy2: number;

  if (dx >= 40) {
    const tension = Math.max(48, Math.min(220, absDx * 0.44 + absDy * 0.12));
    cx1 = x1 + tension;
    cy1 = y1;
    cx2 = x2 - tension;
    cy2 = y2;
  } else {
    // Graceful loop-around curve when connecting backward or nearly vertically
    const backSpan = Math.max(84, Math.min(240, absDx * 0.38 + 90));
    const verticalLift = absDy < 64 ? (dy >= 0 ? 52 : -52) : dy * 0.18;
    cx1 = x1 + backSpan;
    cy1 = y1 + verticalLift;
    cx2 = x2 - backSpan;
    cy2 = y2 - verticalLift;
  }

  const d = `M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;
  // Exact cubic Bézier point at t = 0.5
  const mx = 0.125 * x1 + 0.375 * cx1 + 0.375 * cx2 + 0.125 * x2;
  const my = 0.125 * y1 + 0.375 * cy1 + 0.375 * cy2 + 0.125 * y2;

  return { d, mx, my, cx1, cy1, cx2, cy2 };
}

function evalCubicBezier(
  x1: number,
  y1: number,
  cx1: number,
  cy1: number,
  cx2: number,
  cy2: number,
  x2: number,
  y2: number,
  t: number
): { x: number; y: number } {
  const u = 1 - t;
  const uu = u * u;
  const uuu = uu * u;
  const tt = t * t;
  const ttt = tt * t;
  return {
    x: uuu * x1 + 3 * uu * t * cx1 + 3 * u * tt * cx2 + ttt * x2,
    y: uuu * y1 + 3 * uu * t * cy1 + 3 * u * tt * cy2 + ttt * y2,
  };
}

function findVisibleSegmentMidpoint(
  sx: (t: number) => number,
  sy: (t: number) => number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): { left: number; top: number } | null {
  const SAMPLES = 80;
  let bestRun: Array<{ x: number; y: number; dist: number }> | null = null;
  let bestLen = -1;
  let currentRun: Array<{ x: number; y: number; dist: number }> = [];
  let currentLen = 0;

  const commitRun = () => {
    if (currentRun.length === 0) return;
    if (currentLen > bestLen) {
      bestLen = currentLen;
      bestRun = currentRun;
    }
    currentRun = [];
    currentLen = 0;
  };

  for (let i = 0; i <= SAMPLES; i++) {
    const t = i / SAMPLES;
    const x = sx(t);
    const y = sy(t);
    const inside = x >= minX && x <= maxX && y >= minY && y <= maxY;
    if (inside) {
      if (currentRun.length > 0) {
        const prev = currentRun[currentRun.length - 1];
        currentLen += Math.hypot(x - prev.x, y - prev.y);
      }
      currentRun.push({ x, y, dist: currentLen });
    } else {
      commitRun();
    }
  }
  commitRun();

  if (!bestRun || (bestRun as Array<{ x: number; y: number; dist: number }>).length === 0) {
    return null;
  }

  const run = bestRun as Array<{ x: number; y: number; dist: number }>;
  if (run.length === 1 || bestLen <= 0) {
    return { left: run[0].x, top: run[0].y };
  }

  const targetDist = bestLen / 2;
  for (let i = 1; i < run.length; i++) {
    if (run[i].dist >= targetDist) {
      const prev = run[i - 1];
      const curr = run[i];
      const segLen = curr.dist - prev.dist;
      const ratio = segLen > 0 ? (targetDist - prev.dist) / segLen : 0;
      return {
        left: prev.x + (curr.x - prev.x) * ratio,
        top: prev.y + (curr.y - prev.y) * ratio,
      };
    }
  }

  const last = run[run.length - 1];
  return { left: last.x, top: last.y };
}

export const CanvasEdges: React.FC<CanvasEdgesProps> = ({
  viewport,
  containerSize,
  nodes,
  edges,
  hiddenNodeIds,
  selectedNodeIds,
  selectedEdgeId,
  dragConnection,
  onSelectEdge,
  onCutEdge,
}) => {
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);

  const selectedNodeIdSet = React.useMemo(() => new Set(selectedNodeIds), [selectedNodeIds]);

  const nodeMap = React.useMemo(() => {
    const map = new Map<string, CanvasNode>();
    for (const n of nodes) map.set(n.id, n);
    return map;
  }, [nodes]);

  const renderedEdges = React.useMemo(() => {
    return edges
      .map((edge) => {
        const source = nodeMap.get(edge.sourceId);
        const target = nodeMap.get(edge.targetId);
        if (!source || !target) return null;

        const effectiveSource = getTopmostCollapsedAncestor(source.id, nodeMap) ?? source;
        const effectiveTarget = getTopmostCollapsedAncestor(target.id, nodeMap) ?? target;
        if (effectiveSource.id === effectiveTarget.id) return null;
        if (hiddenNodeIds.has(effectiveSource.id) || hiddenNodeIds.has(effectiveTarget.id)) {
          return null;
        }

        const sourceWing = getNodeHorizontalWingOffset(effectiveSource);
        const targetWing = getNodeHorizontalWingOffset(effectiveTarget);
        const x1 = effectiveSource.x + effectiveSource.width + sourceWing;
        const y1 = effectiveSource.y + effectiveSource.height / 2;
        const x2 = effectiveTarget.x - targetWing;
        const y2 = effectiveTarget.y + effectiveTarget.height / 2;

        const { d, mx, my, cx1, cy1, cx2, cy2 } = computeAdaptiveBezier(x1, y1, x2, y2);
        const isGenerating = target.status === 'generating';
        const isConnectedToSelected =
          selectedNodeIdSet.has(edge.sourceId) ||
          selectedNodeIdSet.has(edge.targetId) ||
          selectedNodeIdSet.has(effectiveSource.id) ||
          selectedNodeIdSet.has(effectiveTarget.id);

        return {
          edge,
          effectiveSource,
          effectiveTarget,
          d,
          mx,
          my,
          cx1,
          cy1,
          cx2,
          cy2,
          x1,
          y1,
          x2,
          y2,
          isGenerating,
          isConnectedToSelected,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [edges, nodeMap, hiddenNodeIds, selectedNodeIdSet]);

  const selectedEdgeData = renderedEdges.find((item) => item.edge.id === selectedEdgeId);

  const selectedEdgeCutPos = React.useMemo(() => {
    if (!selectedEdgeData) return null;
    const {
      effectiveSource,
      effectiveTarget,
      x1,
      y1,
      cx1,
      cy1,
      cx2,
      cy2,
      x2,
      y2,
      mx,
      my,
    } = selectedEdgeData;

    const midScreen = {
      left: mx * viewport.k + viewport.x,
      top: my * viewport.k + viewport.y,
    };

    const vw = containerSize.width;
    const vh = containerSize.height;
    if (vw <= 0 || vh <= 0) return midScreen;

    const isEndpointFullyVisible = (node: CanvasNode, ax: number, ay: number) => {
      const left = node.x * viewport.k + viewport.x;
      const right = (node.x + node.width) * viewport.k + viewport.x;
      const top = node.y * viewport.k + viewport.y;
      const bottom = (node.y + node.height) * viewport.k + viewport.y;
      const sax = ax * viewport.k + viewport.x;
      const say = ay * viewport.k + viewport.y;
      return (
        left >= 0 &&
        right <= vw &&
        top >= 0 &&
        bottom <= vh &&
        sax >= 0 &&
        sax <= vw &&
        say >= 0 &&
        say <= vh
      );
    };

    const bothFullyVisible =
      isEndpointFullyVisible(effectiveSource, x1, y1) &&
      isEndpointFullyVisible(effectiveTarget, x2, y2);

    if (bothFullyVisible) {
      return midScreen;
    }

    const evalScreenX = (t: number) =>
      evalCubicBezier(x1, y1, cx1, cy1, cx2, cy2, x2, y2, t).x * viewport.k + viewport.x;
    const evalScreenY = (t: number) =>
      evalCubicBezier(x1, y1, cx1, cy1, cx2, cy2, x2, y2, t).y * viewport.k + viewport.y;

    const safePad = 28;
    const safeMinX = Math.min(safePad, vw / 2);
    const safeMaxX = Math.max(vw - safePad, vw / 2);
    const safeMinY = Math.min(safePad, vh / 2);
    const safeMaxY = Math.max(vh - safePad, vh / 2);

    const safeMid = findVisibleSegmentMidpoint(
      evalScreenX,
      evalScreenY,
      safeMinX,
      safeMinY,
      safeMaxX,
      safeMaxY
    );
    if (safeMid) return safeMid;

    // Fallback when a curve segment grazes only the outer margin strip of the viewport
    const rawMid = findVisibleSegmentMidpoint(evalScreenX, evalScreenY, 0, 0, vw, vh);
    if (!rawMid) return null;

    const clampPad = 20;
    const clampMinX = Math.min(clampPad, vw / 2);
    const clampMaxX = Math.max(vw - clampPad, vw / 2);
    const clampMinY = Math.min(clampPad, vh / 2);
    const clampMaxY = Math.max(vh - clampPad, vh / 2);
    return {
      left: Math.max(clampMinX, Math.min(clampMaxX, rawMid.left)),
      top: Math.max(clampMinY, Math.min(clampMaxY, rawMid.top)),
    };
  }, [selectedEdgeData, viewport.x, viewport.y, viewport.k, containerSize.width, containerSize.height]);

  const invScale = 1 / Math.max(0.35, viewport.k);
  const portDotR = 3.2 * invScale;

  const dragBezier = dragConnection
    ? dragConnection.direction === 'incoming'
      ? computeAdaptiveBezier(
          dragConnection.currentX,
          dragConnection.currentY,
          dragConnection.startX,
          dragConnection.startY
        )
      : computeAdaptiveBezier(
          dragConnection.startX,
          dragConnection.startY,
          dragConnection.currentX,
          dragConnection.currentY
        )
    : null;

  return (
    <>
      <svg className="absolute inset-0 z-[5] w-full h-full pointer-events-none overflow-visible">
        <defs>
          <linearGradient id="edge-flow-gradient" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#5E8BFF" stopOpacity="0.2" />
            <stop offset="50%" stopColor="#93B4FF" stopOpacity="1" />
            <stop offset="100%" stopColor="#5E8BFF" stopOpacity="0.2" />
          </linearGradient>
        </defs>

        <g transform={`translate(${viewport.x}, ${viewport.y}) scale(${viewport.k})`}>
          {renderedEdges.map(({ edge, d, x1, y1, x2, y2, cx1, cx2, cy1, cy2, isGenerating, isConnectedToSelected }) => {
            // A cubic lies inside the convex hull of its four control points.
            if (Math.max(x1, x2, cx1, cx2) * viewport.k + viewport.x < -24 ||
                Math.min(x1, x2, cx1, cx2) * viewport.k + viewport.x > containerSize.width + 24 ||
                Math.max(y1, y2, cy1, cy2) * viewport.k + viewport.y < -24 ||
                Math.min(y1, y2, cy1, cy2) * viewport.k + viewport.y > containerSize.height + 24) return null;
            const isSelected = edge.id === selectedEdgeId;
            const isHovered = edge.id === hoveredEdgeId;
            const isActive = isSelected || isHovered || isGenerating || isConnectedToSelected;


            return (
              <g key={edge.id}>
                {/* Subtle cobalt outer ambient bloom on selected, connected, or generating edges */}
                {isActive && (
                  <path
                    d={d}
                    fill="none"
                    stroke={
                      isSelected
                        ? 'rgba(94, 139, 255, 0.22)'
                        : isGenerating
                        ? 'rgba(94, 139, 255, 0.28)'
                        : 'rgba(94, 139, 255, 0.2)'
                    }
                    strokeWidth={isSelected ? 7 : 5}
                    vectorEffect="non-scaling-stroke"
                    strokeLinecap="round"
                  />
                )}

                {/* Base cubic Bézier wire */}
                <path
                  d={d}
                  fill="none"
                  stroke={
                    isSelected
                      ? '#7AA2FF'
                      : isGenerating
                      ? 'rgba(94, 139, 255, 0.56)'
                      : isConnectedToSelected
                      ? 'rgba(110, 152, 255, 0.52)'
                      : isHovered
                      ? '#a6c5ff'
                      : 'rgba(162, 177, 207, 0.52)'
                  }
                  strokeWidth={
                    isSelected
                      ? 2.1
                      : isGenerating || isHovered
                      ? 1.85
                      : isConnectedToSelected
                      ? 1.75
                      : 1.5
                  }
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                  className="transition-[stroke,stroke-width] duration-150"
                />

                {/* High-intensity data-flow energy pulse when downstream node is generating */}
                {isGenerating && (
                  <>
                    <path
                      d={d}
                      fill="none"
                      stroke="rgba(94, 139, 255, 0.5)"
                      strokeWidth={4.5}
                      strokeDasharray="10 34"
                      vectorEffect="non-scaling-stroke"
                      strokeLinecap="round"
                      className="animate-edge-flow"
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke="#BDD3FF"
                      strokeWidth={2.2}
                      strokeDasharray="10 34"
                      vectorEffect="non-scaling-stroke"
                      strokeLinecap="round"
                      className="animate-edge-flow"
                    />
                  </>
                )}

                {/* Directional cobalt micro-glow energy pulse on edges connected to selected node(s) */}
                {!isGenerating && (isConnectedToSelected || isSelected) && (
                  <>
                    <path
                      d={d}
                      fill="none"
                      stroke="rgba(94, 139, 255, 0.46)"
                      strokeWidth={4.5}
                      strokeDasharray="8 48"
                      vectorEffect="non-scaling-stroke"
                      strokeLinecap="round"
                      className="animate-edge-selected-flow"
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke="#BFD6FF"
                      strokeWidth={1.95}
                      strokeDasharray="8 48"
                      vectorEffect="non-scaling-stroke"
                      strokeLinecap="round"
                      className="animate-edge-selected-flow"
                    />
                  </>
                )}

                {/* Precision port terminal dots */}
                <circle
                  cx={x1}
                  cy={y1}
                  r={isActive ? portDotR * 1.15 : portDotR * 0.85}
                  fill={isHovered ? '#F4F4F5' : isActive ? '#7AA2FF' : '#71717A'}
                  stroke="#08080A"
                  strokeWidth={1.2 * invScale}
                />
                <circle
                  cx={x2}
                  cy={y2}
                  r={isActive ? portDotR * 1.15 : portDotR * 0.85}
                  fill={isHovered ? '#F4F4F5' : isActive ? '#7AA2FF' : '#71717A'}
                  stroke="#08080A"
                  strokeWidth={1.2 * invScale}
                />

                {/* Wide invisible hit target for effortless clicking & hovering */}
                <path
                  d={d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={18}
                  vectorEffect="non-scaling-stroke"
                  className="pointer-events-auto cursor-pointer"
                  onMouseEnter={() => setHoveredEdgeId(edge.id)}
                  onMouseLeave={() => setHoveredEdgeId((prev) => (prev === edge.id ? null : prev))}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onSelectEdge(edge.id);
                  }}
                />
              </g>
            );
          })}

          {/* Interactive dashed preview wire while dragging from an output handle */}
          {dragConnection && dragBezier && (
            <g>
              {dragConnection.snapTargetId && (
                <path
                  d={dragBezier.d}
                  fill="none"
                  stroke="rgba(94, 139, 255, 0.25)"
                  strokeWidth={6}
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                />
              )}
              <path
                d={dragBezier.d}
                fill="none"
                stroke={dragConnection.snapTargetId ? '#7AA2FF' : 'rgba(255, 255, 255, 0.62)'}
                strokeWidth={1.85}
                strokeDasharray={dragConnection.snapTargetId ? undefined : '6 5'}
                className={dragConnection.snapTargetId ? undefined : 'studio-wire-preview'}
                vectorEffect="non-scaling-stroke"
                strokeLinecap="round"
              />
              <circle
                cx={dragConnection.startX}
                cy={dragConnection.startY}
                r={3.5 * invScale}
                fill="#7AA2FF"
              />
              <circle
                cx={dragConnection.currentX}
                cy={dragConnection.currentY}
                r={4 * invScale}
                fill={dragConnection.snapTargetId ? '#7AA2FF' : '#F4F4F5'}
                stroke="#08080A"
                strokeWidth={1.4 * invScale}
              />
            </g>
          )}
        </g>
      </svg>

      {/* Screen-space architectural Scissors Cut Button (tracks visible segment midpoint when either endpoint exits viewport) */}
      {selectedEdgeData && selectedEdgeCutPos && (
        <button
          type="button"
          data-tooltip="剪断连线"
          data-tooltip-side="top"
          aria-label="剪断连线"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onCutEdge(selectedEdgeData.edge.id);
          }}
          style={{
            left: selectedEdgeCutPos.left,
            top: selectedEdgeCutPos.top,
          }}
          className="studio-cut fixed -translate-x-1/2 -translate-y-1/2 z-30 w-8 h-8 rounded-full obsidian-popover text-zinc-200 hover:bg-rose-500/90 hover:border-rose-400/80 hover:text-white flex items-center justify-center transition-colors duration-150 cursor-pointer"
        >
          <Scissors className="w-3.5 h-3.5" />
        </button>
      )}
    </>
  );
};
