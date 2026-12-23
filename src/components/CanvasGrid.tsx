import { GRID_SIZE } from '../utils/viewport';
import React from 'react';
import { ViewportState } from '../types/canvas';

interface CanvasGridProps {
  viewport: ViewportState;
}

export const CanvasGrid: React.FC<CanvasGridProps> = ({ viewport }) => {
  // Adaptive step so dots stay optically calm at every zoom level
  const multiplier = Math.max(1, 2 ** Math.ceil(Math.log2(12 / (GRID_SIZE * viewport.k))));
  const effectiveStep = GRID_SIZE * multiplier;
  const scaledSize = effectiveStep * viewport.k;
  const dotRadius = Math.max(0.75, Math.min(1.5, 1.05 * Math.sqrt(viewport.k)));

  const offsetX = ((viewport.x % scaledSize) + scaledSize) % scaledSize;
  const offsetY = ((viewport.y % scaledSize) + scaledSize) % scaledSize;

  // Subtle major coordinate grid dots every 5 minor steps
  const majorStep = effectiveStep * 5;
  const majorScaled = majorStep * viewport.k;
  const majorOffsetX = ((viewport.x % majorScaled) + majorScaled) % majorScaled;
  const majorOffsetY = ((viewport.y % majorScaled) + majorScaled) % majorScaled;
  const showMajor = viewport.k >= 0.55;

  return (
    <div aria-hidden="true" className="absolute inset-0 pointer-events-none bg-[#0c0d11]">
      {/* Subtle overhead studio light gradient for obsidian optical depth */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 75% 60% at 50% 0%, rgba(94, 139, 255, 0.045) 0%, rgba(255, 255, 255, 0.015) 38%, transparent 72%)',
        }}
      />

      {/* Minor precision dot matrix */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: `radial-gradient(circle, rgba(191, 201, 230, 0.12) ${dotRadius}px, transparent ${dotRadius}px)`,
          backgroundSize: `${scaledSize}px ${scaledSize}px`,
          backgroundPosition: `${offsetX - scaledSize / 2}px ${offsetY - scaledSize / 2}px`,
        }}
      />

      {/* Faint major coordinate intersection accents */}
      {showMajor && (
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: `radial-gradient(circle, rgba(161, 185, 255, 0.12) ${
              dotRadius + 0.35
            }px, transparent ${dotRadius + 0.35}px)`,
            backgroundSize: `${majorScaled}px ${majorScaled}px`,
            backgroundPosition: `${majorOffsetX - majorScaled / 2}px ${majorOffsetY - majorScaled / 2}px`,
          }}
        />
      )}
    </div>
  );
};
