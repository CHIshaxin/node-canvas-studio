import React from 'react';
import { ViewportState } from '../types/canvas';

interface CanvasGridProps {
  viewport: ViewportState;
}

export const CanvasGrid: React.FC<CanvasGridProps> = ({ viewport }) => {
  // Adaptive step so dots stay optically calm at every zoom level
  const baseStep = 24;
  const effectiveStep = viewport.k < 0.35 ? baseStep * 3 : viewport.k < 0.55 ? baseStep * 2 : baseStep;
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
    <div aria-hidden="true" className="absolute inset-0 pointer-events-none bg-[#08080A]">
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
          backgroundImage: `radial-gradient(circle, rgba(255, 255, 255, 0.13) ${dotRadius}px, transparent ${dotRadius}px)`,
          backgroundSize: `${scaledSize}px ${scaledSize}px`,
          backgroundPosition: `${offsetX}px ${offsetY}px`,
        }}
      />

      {/* Faint major coordinate intersection accents */}
      {showMajor && (
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: `radial-gradient(circle, rgba(161, 185, 255, 0.22) ${
              dotRadius + 0.35
            }px, transparent ${dotRadius + 0.35}px)`,
            backgroundSize: `${majorScaled}px ${majorScaled}px`,
            backgroundPosition: `${majorOffsetX}px ${majorOffsetY}px`,
          }}
        />
      )}
    </div>
  );
};
