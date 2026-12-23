import { CanvasNode } from '../types/canvas';

export interface AlignmentGuideLine {
  id: string;
  orientation: 'vertical' | 'horizontal';
  position: number;
  start: number;
  end: number;
  anchors: { x: number; y: number }[];
}

export interface SpacingGuide {
  id: string;
  orientation: 'horizontal' | 'vertical';
  from: number;
  to: number;
  cross: number;
  distance: number;
}

export interface SmartGuidesResult {
  dx: number;
  dy: number;
  snappedX: boolean;
  snappedY: boolean;
  lines: AlignmentGuideLine[];
  spacings: SpacingGuide[];
}

export interface WorldRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const SCREEN_SNAP_THRESHOLD_PX = 6;
const SPACING_EPSILON_PX = 6;

function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number, pad = 0): boolean {
  return aStart < bEnd + pad && aEnd > bStart - pad;
}

/**
 * Computes Figma-style magnetic alignment guides (left/center/right & top/middle/bottom)
 * and equal-gap spacing guides between the dragged selection bounds and visible peer nodes.
 */
export function computeSmartGuides(
  dragRect: WorldRect,
  peerNodes: CanvasNode[],
  viewportScale: number
): SmartGuidesResult {
  const threshold = SCREEN_SNAP_THRESHOLD_PX / Math.max(0.1, viewportScale);

  const dragLeft = dragRect.left;
  const dragCenterX = dragRect.left + dragRect.width / 2;
  const dragRight = dragRect.left + dragRect.width;

  const dragTop = dragRect.top;
  const dragCenterY = dragRect.top + dragRect.height / 2;
  const dragBottom = dragRect.top + dragRect.height;

  // 1. Edge & Center Alignment Detection (X axis)
  let bestDeltaX: number | null = null;
  let bestDistX = threshold + 0.001;

  for (const peer of peerNodes) {
    const peerXPoints = [peer.x, peer.x + peer.width / 2, peer.x + peer.width];
    const dragXPoints = [dragLeft, dragCenterX, dragRight];
    for (const dp of dragXPoints) {
      for (const pp of peerXPoints) {
        const diff = pp - dp;
        const absDiff = Math.abs(diff);
        if (absDiff < bestDistX) {
          bestDistX = absDiff;
          bestDeltaX = diff;
        }
      }
    }
  }

  // 2. Edge & Center Alignment Detection (Y axis)
  let bestDeltaY: number | null = null;
  let bestDistY = threshold + 0.001;

  for (const peer of peerNodes) {
    const peerYPoints = [peer.y, peer.y + peer.height / 2, peer.y + peer.height];
    const dragYPoints = [dragTop, dragCenterY, dragBottom];
    for (const dp of dragYPoints) {
      for (const pp of peerYPoints) {
        const diff = pp - dp;
        const absDiff = Math.abs(diff);
        if (absDiff < bestDistY) {
          bestDistY = absDiff;
          bestDeltaY = diff;
        }
      }
    }
  }

  let appliedDx = bestDeltaX ?? 0;
  let appliedDy = bestDeltaY ?? 0;
  let snappedX = bestDeltaX !== null;
  let snappedY = bestDeltaY !== null;

  // 3. Equal-Gap Spacing Detection (Horizontal & Vertical)
  const spacingThreshold = SPACING_EPSILON_PX / Math.max(0.1, viewportScale);
  const spacings: SpacingGuide[] = [];

  // Horizontal equal-spacing detection among vertically overlapping peers
  const testTop = dragTop + appliedDy;
  const testBottom = dragBottom + appliedDy;
  const hPeers = peerNodes
    .filter((p) => rangesOverlap(testTop, testBottom, p.y, p.y + p.height, 24))
    .sort((a, b) => a.x - b.x);

  if (hPeers.length >= 2) {
    const curLeft = dragLeft + appliedDx;
    const curRight = dragRight + appliedDx;

    // Case A: Dragged rect sits between leftPeer and rightPeer -> snap to exact center gap
    let leftPeer: CanvasNode | null = null;
    let rightPeer: CanvasNode | null = null;
    for (const p of hPeers) {
      if (p.x + p.width <= curLeft + spacingThreshold) {
        leftPeer = p;
      } else if (p.x >= curRight - spacingThreshold && !rightPeer) {
        rightPeer = p;
      }
    }

    if (leftPeer && rightPeer) {
      const totalSpace = rightPeer.x - (leftPeer.x + leftPeer.width) - dragRect.width;
      if (totalSpace > 8) {
        const idealLeft = leftPeer.x + leftPeer.width + totalSpace / 2;
        const diff = idealLeft - dragLeft;
        if (!snappedX && Math.abs(diff) <= spacingThreshold) {
          appliedDx = diff;
          snappedX = true;
        }
        const finalLeft = dragLeft + appliedDx;
        const finalRight = dragRight + appliedDx;
        const gapL = Math.round(finalLeft - (leftPeer.x + leftPeer.width));
        const gapR = Math.round(rightPeer.x - finalRight);
        if (gapL > 4 && Math.abs(gapL - gapR) <= 2) {
          const cross = Math.round(
            (Math.max(testTop, leftPeer.y, rightPeer.y) +
              Math.min(testBottom, leftPeer.y + leftPeer.height, rightPeer.y + rightPeer.height)) /
              2
          );
          const safeCross = Number.isFinite(cross) ? cross : testTop + dragRect.height / 2;
          spacings.push(
            {
              id: `h-gap-l-${leftPeer.id}`,
              orientation: 'horizontal',
              from: leftPeer.x + leftPeer.width,
              to: finalLeft,
              cross: safeCross,
              distance: gapL,
            },
            {
              id: `h-gap-r-${rightPeer.id}`,
              orientation: 'horizontal',
              from: finalRight,
              to: rightPeer.x,
              cross: safeCross,
              distance: gapR,
            }
          );
        }
      }
    } else {
      // Case B: Dragged rect continues an equal-gap sequence on right or left of two adjacent peers
      for (let i = 0; i < hPeers.length - 1; i++) {
        const a = hPeers[i];
        const b = hPeers[i + 1];
        const peerGap = b.x - (a.x + a.width);
        if (peerGap <= 8) continue;

        // Right continuation: a -> b -> drag
        const idealRightLeft = b.x + b.width + peerGap;
        if (!snappedX && Math.abs(idealRightLeft - dragLeft) <= spacingThreshold) {
          appliedDx = idealRightLeft - dragLeft;
          snappedX = true;
        }
        const finalLeft = dragLeft + appliedDx;
        const gapAfterB = Math.round(finalLeft - (b.x + b.width));
        if (gapAfterB > 4 && Math.abs(gapAfterB - Math.round(peerGap)) <= 2) {
          const cross = testTop + dragRect.height / 2;
          spacings.push(
            {
              id: `h-seq-1-${a.id}-${b.id}`,
              orientation: 'horizontal',
              from: a.x + a.width,
              to: b.x,
              cross,
              distance: Math.round(peerGap),
            },
            {
              id: `h-seq-2-${b.id}`,
              orientation: 'horizontal',
              from: b.x + b.width,
              to: finalLeft,
              cross,
              distance: gapAfterB,
            }
          );
          break;
        }

        // Left continuation: drag -> a -> b
        const idealLeftRight = a.x - peerGap;
        const idealLeft = idealLeftRight - dragRect.width;
        if (!snappedX && Math.abs(idealLeft - dragLeft) <= spacingThreshold) {
          appliedDx = idealLeft - dragLeft;
          snappedX = true;
        }
        const finalRight = dragRight + appliedDx;
        const gapBeforeA = Math.round(a.x - finalRight);
        if (gapBeforeA > 4 && Math.abs(gapBeforeA - Math.round(peerGap)) <= 2) {
          const cross = testTop + dragRect.height / 2;
          spacings.push(
            {
              id: `h-seq-l1-${a.id}`,
              orientation: 'horizontal',
              from: finalRight,
              to: a.x,
              cross,
              distance: gapBeforeA,
            },
            {
              id: `h-seq-l2-${a.id}-${b.id}`,
              orientation: 'horizontal',
              from: a.x + a.width,
              to: b.x,
              cross,
              distance: Math.round(peerGap),
            }
          );
          break;
        }
      }
    }
  }

  // Vertical equal-spacing detection among horizontally overlapping peers
  const testLeft = dragLeft + appliedDx;
  const testRight = dragRight + appliedDx;
  const vPeers = peerNodes
    .filter((p) => rangesOverlap(testLeft, testRight, p.x, p.x + p.width, 24))
    .sort((a, b) => a.y - b.y);

  if (vPeers.length >= 2) {
    const curTop = dragTop + appliedDy;
    const curBottom = dragBottom + appliedDy;

    let topPeer: CanvasNode | null = null;
    let bottomPeer: CanvasNode | null = null;
    for (const p of vPeers) {
      if (p.y + p.height <= curTop + spacingThreshold) {
        topPeer = p;
      } else if (p.y >= curBottom - spacingThreshold && !bottomPeer) {
        bottomPeer = p;
      }
    }

    if (topPeer && bottomPeer) {
      const totalSpace = bottomPeer.y - (topPeer.y + topPeer.height) - dragRect.height;
      if (totalSpace > 8) {
        const idealTop = topPeer.y + topPeer.height + totalSpace / 2;
        const diff = idealTop - dragTop;
        if (!snappedY && Math.abs(diff) <= spacingThreshold) {
          appliedDy = diff;
          snappedY = true;
        }
        const finalTop = dragTop + appliedDy;
        const finalBottom = dragBottom + appliedDy;
        const gapT = Math.round(finalTop - (topPeer.y + topPeer.height));
        const gapB = Math.round(bottomPeer.y - finalBottom);
        if (gapT > 4 && Math.abs(gapT - gapB) <= 2) {
          const cross = testLeft + dragRect.width / 2;
          spacings.push(
            {
              id: `v-gap-t-${topPeer.id}`,
              orientation: 'vertical',
              from: topPeer.y + topPeer.height,
              to: finalTop,
              cross,
              distance: gapT,
            },
            {
              id: `v-gap-b-${bottomPeer.id}`,
              orientation: 'vertical',
              from: finalBottom,
              to: bottomPeer.y,
              cross,
              distance: gapB,
            }
          );
        }
      }
    } else {
      for (let i = 0; i < vPeers.length - 1; i++) {
        const a = vPeers[i];
        const b = vPeers[i + 1];
        const peerGap = b.y - (a.y + a.height);
        if (peerGap <= 8) continue;

        const idealBelowTop = b.y + b.height + peerGap;
        if (!snappedY && Math.abs(idealBelowTop - dragTop) <= spacingThreshold) {
          appliedDy = idealBelowTop - dragTop;
          snappedY = true;
        }
        const finalTop = dragTop + appliedDy;
        const gapAfterB = Math.round(finalTop - (b.y + b.height));
        if (gapAfterB > 4 && Math.abs(gapAfterB - Math.round(peerGap)) <= 2) {
          const cross = testLeft + dragRect.width / 2;
          spacings.push(
            {
              id: `v-seq-1-${a.id}-${b.id}`,
              orientation: 'vertical',
              from: a.y + a.height,
              to: b.y,
              cross,
              distance: Math.round(peerGap),
            },
            {
              id: `v-seq-2-${b.id}`,
              orientation: 'vertical',
              from: b.y + b.height,
              to: finalTop,
              cross,
              distance: gapAfterB,
            }
          );
          break;
        }

        const idealAboveTop = a.y - peerGap - dragRect.height;
        if (!snappedY && Math.abs(idealAboveTop - dragTop) <= spacingThreshold) {
          appliedDy = idealAboveTop - dragTop;
          snappedY = true;
        }
        const finalBottom = dragBottom + appliedDy;
        const gapBeforeA = Math.round(a.y - finalBottom);
        if (gapBeforeA > 4 && Math.abs(gapBeforeA - Math.round(peerGap)) <= 2) {
          const cross = testLeft + dragRect.width / 2;
          spacings.push(
            {
              id: `v-seq-t1-${a.id}`,
              orientation: 'vertical',
              from: finalBottom,
              to: a.y,
              cross,
              distance: gapBeforeA,
            },
            {
              id: `v-seq-t2-${a.id}-${b.id}`,
              orientation: 'vertical',
              from: a.y + a.height,
              to: b.y,
              cross,
              distance: Math.round(peerGap),
            }
          );
          break;
        }
      }
    }
  }

  // 4. Build final alignment lines matching snapped coordinates
  const finalLeft = dragLeft + appliedDx;
  const finalCenterX = finalLeft + dragRect.width / 2;
  const finalRight = finalLeft + dragRect.width;

  const finalTop = dragTop + appliedDy;
  const finalCenterY = finalTop + dragRect.height / 2;
  const finalBottom = finalTop + dragRect.height;

  const lines: AlignmentGuideLine[] = [];
  const vLineMap = new Map<number, { min: number; max: number; anchors: { x: number; y: number }[] }>();
  const hLineMap = new Map<number, { min: number; max: number; anchors: { x: number; y: number }[] }>();

  const matchEps = 0.5 / Math.max(1, viewportScale);

  for (const peer of peerNodes) {
    const peerXs = [peer.x, peer.x + peer.width / 2, peer.x + peer.width];
    const dragXs = [finalLeft, finalCenterX, finalRight];
    for (const dxVal of dragXs) {
      for (const pxVal of peerXs) {
        if (Math.abs(dxVal - pxVal) <= matchEps) {
          const key = Math.round(pxVal * 2) / 2;
          const entry = vLineMap.get(key) ?? {
            min: Math.min(finalTop, peer.y),
            max: Math.max(finalBottom, peer.y + peer.height),
            anchors: [],
          };
          entry.min = Math.min(entry.min, finalTop, peer.y);
          entry.max = Math.max(entry.max, finalBottom, peer.y + peer.height);
          entry.anchors.push(
            { x: pxVal, y: finalTop + dragRect.height / 2 },
            { x: pxVal, y: peer.y + peer.height / 2 }
          );
          vLineMap.set(key, entry);
        }
      }
    }

    const peerYs = [peer.y, peer.y + peer.height / 2, peer.y + peer.height];
    const dragYs = [finalTop, finalCenterY, finalBottom];
    for (const dyVal of dragYs) {
      for (const pyVal of peerYs) {
        if (Math.abs(dyVal - pyVal) <= matchEps) {
          const key = Math.round(pyVal * 2) / 2;
          const entry = hLineMap.get(key) ?? {
            min: Math.min(finalLeft, peer.x),
            max: Math.max(finalRight, peer.x + peer.width),
            anchors: [],
          };
          entry.min = Math.min(entry.min, finalLeft, peer.x);
          entry.max = Math.max(entry.max, finalRight, peer.x + peer.width);
          entry.anchors.push(
            { x: finalLeft + dragRect.width / 2, y: pyVal },
            { x: peer.x + peer.width / 2, y: pyVal }
          );
          hLineMap.set(key, entry);
        }
      }
    }
  }

  vLineMap.forEach((entry, pos) => {
    lines.push({
      id: `v-${pos}`,
      orientation: 'vertical',
      position: pos,
      start: entry.min - 18,
      end: entry.max + 18,
      anchors: entry.anchors,
    });
  });

  hLineMap.forEach((entry, pos) => {
    lines.push({
      id: `h-${pos}`,
      orientation: 'horizontal',
      position: pos,
      start: entry.min - 18,
      end: entry.max + 18,
      anchors: entry.anchors,
    });
  });

  return {
    dx: appliedDx,
    dy: appliedDy,
    snappedX,
    snappedY,
    lines,
    spacings,
  };
}
