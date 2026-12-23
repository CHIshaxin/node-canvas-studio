import React from 'react';
import { AlignmentGuideLine, SpacingGuide } from '../utils/smartGuides';
import { ViewportState } from '../types/canvas';

interface SmartGuidesOverlayProps {
  viewport: ViewportState;
  lines: AlignmentGuideLine[];
  spacings: SpacingGuide[];
}

export const SmartGuidesOverlay: React.FC<SmartGuidesOverlayProps> = ({
  viewport,
  lines,
  spacings,
}) => {
  if (lines.length === 0 && spacings.length === 0) return null;

  const invScale = 1 / Math.max(0.1, viewport.k);
  const crossSize = 3.5 * invScale;
  const tickHalf = 4.5 * invScale;

  return (
    <>
      <svg
        aria-hidden="true"
        className="absolute inset-0 z-[18] w-full h-full pointer-events-none overflow-visible"
      >
        <g transform={`translate(${viewport.x}, ${viewport.y}) scale(${viewport.k})`}>
          {/* Architectural alignment axis lines (Glacier Cobalt) */}
          {lines.map((line) => (
            <g key={line.id}>
              {line.orientation === 'vertical' ? (
                <line
                  x1={line.position}
                  y1={line.start}
                  x2={line.position}
                  y2={line.end}
                  stroke="#5E8BFF"
                  strokeWidth={1}
                  strokeOpacity={0.9}
                  vectorEffect="non-scaling-stroke"
                />
              ) : (
                <line
                  x1={line.start}
                  y1={line.position}
                  x2={line.end}
                  y2={line.position}
                  stroke="#5E8BFF"
                  strokeWidth={1}
                  strokeOpacity={0.9}
                  vectorEffect="non-scaling-stroke"
                />
              )}

              {/* Subtle precision crosshairs at matched node centers */}
              {line.anchors.slice(0, 6).map((pt, idx) => (
                <g key={idx} stroke="#8FB0FF" strokeWidth={1.1} vectorEffect="non-scaling-stroke">
                  <line
                    vectorEffect="non-scaling-stroke"
                    x1={pt.x - crossSize}
                    y1={pt.y - crossSize}
                    x2={pt.x + crossSize}
                    y2={pt.y + crossSize}
                  />
                  <line
                    vectorEffect="non-scaling-stroke"
                    x1={pt.x + crossSize}
                    y1={pt.y - crossSize}
                    x2={pt.x - crossSize}
                    y2={pt.y + crossSize}
                  />
                </g>
              ))}
            </g>
          ))}

          {/* Equal-gap spacing measurement bars (Warm Amber) */}
          {spacings.map((sp) => (
            <g key={sp.id}>
              {sp.orientation === 'horizontal' ? (
                <>
                  <line
                    x1={sp.from}
                    y1={sp.cross}
                    x2={sp.to}
                    y2={sp.cross}
                    stroke="#F59E0B"
                    strokeWidth={1.15}
                    vectorEffect="non-scaling-stroke"
                  />
                  <line
                    x1={sp.from}
                    y1={sp.cross - tickHalf}
                    x2={sp.from}
                    y2={sp.cross + tickHalf}
                    stroke="#F59E0B"
                    strokeWidth={1.15}
                    vectorEffect="non-scaling-stroke"
                  />
                  <line
                    x1={sp.to}
                    y1={sp.cross - tickHalf}
                    x2={sp.to}
                    y2={sp.cross + tickHalf}
                    stroke="#F59E0B"
                    strokeWidth={1.15}
                    vectorEffect="non-scaling-stroke"
                  />
                </>
              ) : (
                <>
                  <line
                    x1={sp.cross}
                    y1={sp.from}
                    x2={sp.cross}
                    y2={sp.to}
                    stroke="#F59E0B"
                    strokeWidth={1.15}
                    vectorEffect="non-scaling-stroke"
                  />
                  <line
                    x1={sp.cross - tickHalf}
                    y1={sp.from}
                    x2={sp.cross + tickHalf}
                    y2={sp.from}
                    stroke="#F59E0B"
                    strokeWidth={1.15}
                    vectorEffect="non-scaling-stroke"
                  />
                  <line
                    x1={sp.cross - tickHalf}
                    y1={sp.to}
                    x2={sp.cross + tickHalf}
                    y2={sp.to}
                    stroke="#F59E0B"
                    strokeWidth={1.15}
                    vectorEffect="non-scaling-stroke"
                  />
                </>
              )}
            </g>
          ))}
        </g>
      </svg>

      {/* Screen-space pixel distance labels for equal-gap spacing */}
      {spacings.map((sp) => {
        const midWorldX = sp.orientation === 'horizontal' ? (sp.from + sp.to) / 2 : sp.cross;
        const midWorldY = sp.orientation === 'horizontal' ? sp.cross : (sp.from + sp.to) / 2;
        const sx = midWorldX * viewport.k + viewport.x;
        const sy = midWorldY * viewport.k + viewport.y;
        return (
          <div
            key={`label-${sp.id}`}
            style={{
              left: sx,
              top: sy,
            }}
            className="fixed -translate-x-1/2 -translate-y-1/2 z-[19] pointer-events-none px-1.5 py-0.5 rounded-[5px] bg-[#18140C]/95 border border-amber-500/55 text-[10px] font-mono-tabular font-medium text-amber-300 shadow-[0_4px_12px_rgba(0,0,0,0.65)] whitespace-nowrap"
          >
            {sp.distance}px
          </div>
        );
      })}
    </>
  );
};
